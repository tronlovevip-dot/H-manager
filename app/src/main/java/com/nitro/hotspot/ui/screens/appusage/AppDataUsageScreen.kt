package com.nitro.hotspot.ui.screens.appusage

import android.Manifest
import android.app.DatePickerDialog
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.animateColorAsState
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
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
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.AdminPanelSettings
import androidx.compose.material.icons.rounded.Android
import androidx.compose.material.icons.rounded.ArrowBack
import androidx.compose.material.icons.rounded.ArrowDownward
import androidx.compose.material.icons.rounded.ArrowUpward
import androidx.compose.material.icons.rounded.CellTower
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.History
import androidx.compose.material.icons.rounded.NotificationsActive
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material.icons.rounded.TrendingDown
import androidx.compose.material.icons.rounded.TrendingUp
import androidx.compose.material.icons.rounded.WarningAmber
import androidx.compose.material.icons.rounded.Wifi
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.nitro.hotspot.alerts.SmartAlertConfig
import com.nitro.hotspot.data.model.AppNetworkFilter
import com.nitro.hotspot.data.model.AppSortMode
import com.nitro.hotspot.data.model.AppUsagePeriod
import com.nitro.hotspot.data.model.AppWifiUsageItem
import com.nitro.hotspot.data.model.HapticStyle
import com.nitro.hotspot.data.model.SmartAlertSeverity
import com.nitro.hotspot.data.model.UsageSessionSummary
import com.nitro.hotspot.ui.components.CyberGlassCard
import com.nitro.hotspot.ui.components.GlassDockContainer
import com.nitro.hotspot.ui.components.NitroAmbientBackground
import com.nitro.hotspot.ui.components.NitroCyberEmblem
import com.nitro.hotspot.ui.screens.auth.NitroAuthPrimaryButton
import com.nitro.hotspot.ui.theme.LocalNitroColors
import com.nitro.hotspot.ui.theme.NitroPalette
import com.nitro.hotspot.utils.AndroidSystemBridge
import com.nitro.hotspot.utils.HotspotLogic
import com.nitro.hotspot.viewmodel.AppDataUsageViewModel
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale
import kotlin.math.abs
import kotlin.math.roundToInt

@Composable
fun AppDataUsageScreen(
    viewModel: AppDataUsageViewModel,
    deepLinkAppPackage: String? = null,
    onConsumeDeepLink: () -> Unit = {},
    onBack: () -> Unit,
    showBackButton: Boolean = true
) {
    val state by viewModel.uiState.collectAsStateWithLifecycle()
    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current
    val colors = LocalNitroColors.current
    var showCustomRangeDialog by remember { mutableStateOf(false) }

    val notificationPermissionLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.RequestPermission()
    ) {
        viewModel.refreshNotificationPermission()
    }

    LaunchedEffect(deepLinkAppPackage, state.apps) {
        if (!deepLinkAppPackage.isNullOrBlank() && state.apps.isNotEmpty()) {
            viewModel.selectPackageByDeepLink(deepLinkAppPackage)
            onConsumeDeepLink()
        }
    }

    DisposableEffect(lifecycleOwner) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) {
                viewModel.refreshUsage()
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose {
            lifecycleOwner.lifecycle.removeObserver(observer)
        }
    }

    NitroAmbientBackground {
        Column(modifier = Modifier.fillMaxSize()) {
            // Header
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
                        text = "استهلاك التطبيقات",
                        color = Color(0xFFF0F7FF),
                        fontSize = 12.5.sp,
                        fontWeight = FontWeight.Black,
                        modifier = Modifier.align(Alignment.CenterStart)
                    )

                    NitroCyberEmblem(
                        siteName = state.siteName,
                        modifier = Modifier.align(Alignment.Center),
                        width = 110.dp,
                        height = 44.dp
                    )

                    if (showBackButton) {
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
            }

            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .weight(1f),
                contentAlignment = Alignment.TopCenter
            ) {
                if (!state.hasPermission) {
                    Column(
                        modifier = Modifier
                            .widthIn(max = 520.dp)
                            .fillMaxWidth()
                            .navigationBarsPadding()
                            .padding(horizontal = 16.dp, vertical = 24.dp),
                        verticalArrangement = Arrangement.spacedBy(14.dp)
                    ) {
                        GlassDockContainer(cornerRadius = 26.dp, contentPadding = 20.dp) {
                            Column(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalAlignment = Alignment.CenterHorizontally,
                                verticalArrangement = Arrangement.spacedBy(12.dp)
                            ) {
                                Surface(
                                    shape = CircleShape,
                                    color = colors.gold.copy(alpha = 0.16f),
                                    border = BorderStroke(1.4.dp, colors.gold.copy(alpha = 0.55f)),
                                    modifier = Modifier.size(66.dp)
                                ) {
                                    Box(contentAlignment = Alignment.Center) {
                                        Icon(
                                            imageVector = Icons.Rounded.AdminPanelSettings,
                                            contentDescription = null,
                                            tint = colors.gold,
                                            modifier = Modifier.size(32.dp)
                                        )
                                    }
                                }

                                Text(
                                    text = "مطلوب إذن الوصول إلى بيانات الاستخدام",
                                    color = colors.textPrimary,
                                    fontSize = 17.5.sp,
                                    fontWeight = FontWeight.Black,
                                    textAlign = TextAlign.Center
                                )

                                Text(
                                    text = "لقراءة استهلاك الواي فاي وبيانات الجوال لكل تطبيق بدقة وتفعيل التنبيهات الذكية، يرجى تفعيل صلاحية «الوصول إلى الاستخدام» من إعدادات النظام.",
                                    color = colors.textSecondary,
                                    fontSize = 12.5.sp,
                                    lineHeight = 19.sp,
                                    textAlign = TextAlign.Center
                                )

                                Spacer(modifier = Modifier.height(4.dp))

                                NitroAuthPrimaryButton(
                                    text = "منح صلاحية الوصول للاستخدام",
                                    icon = Icons.Rounded.Settings,
                                    isLoading = false,
                                    accent = colors.gold,
                                    onClick = {
                                        AndroidSystemBridge.openUsageAccessSettings(context)
                                    }
                                )
                            }
                        }
                    }
                } else {
                    val displayedApps = remember(
                        state.apps,
                        state.selectedFilter,
                        state.selectedSort,
                        state.searchQuery
                    ) {
                        val queryLower = state.searchQuery.trim().lowercase()
                        val filtered = state.apps.filter { item ->
                            val matchesSearch = queryLower.isEmpty() ||
                                item.appName.lowercase().contains(queryLower) ||
                                item.packageName.lowercase().contains(queryLower)
                            val matchesNetwork = when (state.selectedFilter) {
                                AppNetworkFilter.ALL -> true
                                AppNetworkFilter.WIFI -> item.wifiTotalBytes > 0L
                                AppNetworkFilter.MOBILE -> item.mobileTotalBytes > 0L
                            }
                            matchesSearch && matchesNetwork
                        }
                        when (state.selectedSort) {
                            AppSortMode.TOTAL_DESC -> filtered.sortedByDescending { it.totalBytes }
                            AppSortMode.GROWTH_DESC -> filtered.sortedByDescending { it.growthPercent ?: Float.NEGATIVE_INFINITY }
                            AppSortMode.NAME_ASC -> filtered.sortedBy { it.appName.lowercase() }
                        }
                    }

                    Column(
                        modifier = Modifier
                            .widthIn(max = 600.dp)
                            .fillMaxSize()
                            .navigationBarsPadding()
                            .padding(horizontal = 14.dp, vertical = 10.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        // Top Mode Switcher (Live Apps vs Usage Sessions)
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            Surface(
                                shape = RoundedCornerShape(12.dp),
                                color = if (!state.showSessionsTab) colors.cyan.copy(alpha = 0.22f) else colors.subCardFill,
                                border = BorderStroke(1.dp, if (!state.showSessionsTab) colors.cyan else colors.subCardBorder),
                                modifier = Modifier
                                    .weight(1f)
                                    .clip(RoundedCornerShape(12.dp))
                                    .clickable {
                                        AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                                        viewModel.toggleSessionsTab(false)
                                    }
                            ) {
                                Box(contentAlignment = Alignment.Center, modifier = Modifier.padding(vertical = 9.dp)) {
                                    Text(
                                        text = "استهلاك التطبيقات",
                                        color = if (!state.showSessionsTab) colors.cyan else colors.textSecondary,
                                        fontSize = 11.5.sp,
                                        fontWeight = FontWeight.ExtraBold
                                    )
                                }
                            }
                            Surface(
                                shape = RoundedCornerShape(12.dp),
                                color = if (state.showSessionsTab) colors.gold.copy(alpha = 0.22f) else colors.subCardFill,
                                border = BorderStroke(1.dp, if (state.showSessionsTab) colors.gold else colors.subCardBorder),
                                modifier = Modifier
                                    .weight(1f)
                                    .clip(RoundedCornerShape(12.dp))
                                    .clickable {
                                        AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                                        viewModel.toggleSessionsTab(true)
                                    }
                            ) {
                                Row(
                                    modifier = Modifier.padding(vertical = 9.dp),
                                    horizontalArrangement = Arrangement.Center,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Icon(Icons.Rounded.History, contentDescription = null, tint = if (state.showSessionsTab) colors.gold else colors.textSecondary, modifier = Modifier.size(15.dp))
                                    Spacer(modifier = Modifier.width(4.dp))
                                    Text(
                                        text = "سجل الجلسات (${state.sessions.size})",
                                        color = if (state.showSessionsTab) colors.gold else colors.textSecondary,
                                        fontSize = 11.5.sp,
                                        fontWeight = FontWeight.ExtraBold
                                    )
                                }
                            }
                        }

                        // Smart Alert Status Bar
                        SmartAlertStatusBar(
                            severity = state.overallSeverity,
                            hasNotificationPermission = state.hasNotificationPermission,
                            showAlertsPanel = state.showAlertsPanel,
                            onToggleAlertsPanel = viewModel::toggleAlertsPanel,
                            onRequestNotificationPermission = {
                                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                                    notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
                                } else {
                                    AndroidSystemBridge.openAppNotificationSettings(context)
                                }
                            }
                        )

                        if (state.showAlertsPanel) {
                            SmartAlertSettingsPanel(
                                config = state.alertConfig,
                                historyCount = state.alertHistory.size,
                                latestAlertMessage = state.alertHistory.firstOrNull()?.message,
                                onSaveConfig = viewModel::saveAlertSettings,
                                onClearHistory = viewModel::clearAlertHistory
                            )
                        }

                        if (state.showSessionsTab) {
                            UsageSessionsSection(
                                sessions = state.sessions,
                                selectedSession = state.selectedSession,
                                snapshots = state.selectedSessionSnapshots,
                                onSelectSession = viewModel::openSessionDetails,
                                onCloseSessionDetails = viewModel::closeSessionDetails,
                                modifier = Modifier.weight(1f)
                            )
                        } else {
                            // Combined Network Summary + Periods
                            CyberGlassCard(cornerRadius = 20.dp, contentPadding = 12.dp) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text(
                                            text = "إجمالي استهلاك التطبيقات",
                                            color = colors.textMuted,
                                            fontSize = 11.sp
                                        )
                                        Text(
                                            text = HotspotLogic.toArabicBytes(state.totalBytes),
                                            color = colors.textPrimary,
                                            fontSize = 16.sp,
                                            fontWeight = FontWeight.Black
                                        )
                                        Row(
                                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                                            verticalAlignment = Alignment.CenterVertically
                                        ) {
                                            Row(horizontalArrangement = Arrangement.spacedBy(3.dp), verticalAlignment = Alignment.CenterVertically) {
                                                Icon(Icons.Rounded.Wifi, contentDescription = null, tint = colors.cyan, modifier = Modifier.size(12.dp))
                                                Text(HotspotLogic.toArabicBytes(state.totalWifiBytes), color = colors.cyan, fontSize = 10.5.sp, fontWeight = FontWeight.Bold)
                                            }
                                            Row(horizontalArrangement = Arrangement.spacedBy(3.dp), verticalAlignment = Alignment.CenterVertically) {
                                                Icon(Icons.Rounded.CellTower, contentDescription = null, tint = NitroPalette.VioletShield, modifier = Modifier.size(12.dp))
                                                Text(HotspotLogic.toArabicBytes(state.totalMobileBytes), color = NitroPalette.VioletShield, fontSize = 10.5.sp, fontWeight = FontWeight.Bold)
                                            }
                                        }
                                    }

                                    Surface(
                                        shape = RoundedCornerShape(12.dp),
                                        color = colors.subCardFill,
                                        border = BorderStroke(1.dp, colors.cyan.copy(alpha = 0.45f)),
                                        modifier = Modifier
                                            .defaultMinSize(minWidth = 42.dp, minHeight = 42.dp)
                                            .clip(RoundedCornerShape(12.dp))
                                            .clickable(enabled = !state.isLoading) {
                                                AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                                                viewModel.refreshUsage()
                                            }
                                    ) {
                                        Box(contentAlignment = Alignment.Center, modifier = Modifier.padding(9.dp)) {
                                            Icon(
                                                imageVector = Icons.Rounded.Refresh,
                                                contentDescription = "تحديث",
                                                tint = colors.cyan,
                                                modifier = Modifier.size(19.dp)
                                            )
                                        }
                                    }
                                }

                                if (state.isSystemEstimate && state.lastUpdatedMillis > 0L) {
                                    Spacer(modifier = Modifier.height(6.dp))
                                    val timeFmt = remember { SimpleDateFormat("HH:mm", Locale.US) }
                                    Text(
                                        text = "آخر تحديث ${timeFmt.format(Date(state.lastUpdatedMillis))} • ${state.estimateNotice}",
                                        color = colors.textMuted,
                                        fontSize = 9.5.sp,
                                        lineHeight = 13.sp
                                    )
                                }

                                Spacer(modifier = Modifier.height(10.dp))

                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .horizontalScroll(rememberScrollState()),
                                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                                ) {
                                    listOf(
                                        AppUsagePeriod.TODAY,
                                        AppUsagePeriod.WEEK,
                                        AppUsagePeriod.MONTH,
                                        AppUsagePeriod.CUSTOM
                                    ).forEach { period ->
                                        val selected = state.selectedPeriod == period
                                        val bgColor by animateColorAsState(
                                            targetValue = if (selected) colors.cyan.copy(alpha = 0.22f) else colors.subCardFill,
                                            label = "app_period_bg"
                                        )
                                        val borderColor by animateColorAsState(
                                            targetValue = if (selected) colors.cyan else colors.subCardBorder,
                                            label = "app_period_border"
                                        )
                                        Surface(
                                            shape = RoundedCornerShape(10.dp),
                                            color = bgColor,
                                            border = BorderStroke(1.dp, borderColor),
                                            modifier = Modifier
                                                .clip(RoundedCornerShape(10.dp))
                                                .clickable {
                                                    AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                                                    if (period == AppUsagePeriod.CUSTOM) {
                                                        showCustomRangeDialog = true
                                                    } else {
                                                        viewModel.onPeriodSelected(period)
                                                    }
                                                }
                                        ) {
                                            Text(
                                                text = period.label,
                                                color = if (selected) colors.cyan else colors.textSecondary,
                                                fontSize = 11.sp,
                                                fontWeight = FontWeight.ExtraBold,
                                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 7.dp)
                                            )
                                        }
                                    }
                                }

                                Spacer(modifier = Modifier.height(8.dp))

                                OutlinedTextField(
                                    value = state.searchQuery,
                                    onValueChange = viewModel::onSearchQueryChange,
                                    placeholder = { Text("ابحث باسم التطبيق...", fontSize = 11.5.sp) },
                                    singleLine = true,
                                    modifier = Modifier.fillMaxWidth(),
                                    colors = OutlinedTextFieldDefaults.colors(
                                        focusedBorderColor = colors.cyan,
                                        unfocusedBorderColor = colors.subCardBorder,
                                        focusedTextColor = colors.textPrimary,
                                        unfocusedTextColor = colors.textPrimary
                                    )
                                )

                                Spacer(modifier = Modifier.height(8.dp))

                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .horizontalScroll(rememberScrollState()),
                                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    AppNetworkFilter.entries.forEach { filter ->
                                        val selected = state.selectedFilter == filter
                                        Surface(
                                            shape = RoundedCornerShape(8.dp),
                                            color = if (selected) colors.gold.copy(alpha = 0.2f) else colors.subCardFill,
                                            border = BorderStroke(1.dp, if (selected) colors.gold else colors.subCardBorder),
                                            modifier = Modifier
                                                .clip(RoundedCornerShape(8.dp))
                                                .clickable { viewModel.onFilterSelected(filter) }
                                        ) {
                                            Text(
                                                text = filter.label,
                                                color = if (selected) colors.gold else colors.textMuted,
                                                fontSize = 10.sp,
                                                fontWeight = FontWeight.Bold,
                                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 5.dp)
                                            )
                                        }
                                    }
                                    Spacer(modifier = Modifier.width(4.dp))
                                    AppSortMode.entries.forEach { sortMode ->
                                        val selected = state.selectedSort == sortMode
                                        Surface(
                                            shape = RoundedCornerShape(8.dp),
                                            color = if (selected) colors.emerald.copy(alpha = 0.2f) else colors.subCardFill,
                                            border = BorderStroke(1.dp, if (selected) colors.emerald else colors.subCardBorder),
                                            modifier = Modifier
                                                .clip(RoundedCornerShape(8.dp))
                                                .clickable { viewModel.onSortSelected(sortMode) }
                                        ) {
                                            Text(
                                                text = sortMode.label,
                                                color = if (selected) colors.emerald else colors.textMuted,
                                                fontSize = 10.sp,
                                                fontWeight = FontWeight.Bold,
                                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 5.dp)
                                            )
                                        }
                                    }
                                }
                            }

                            if (!state.errorMessage.isNullOrBlank()) {
                                Surface(
                                    shape = RoundedCornerShape(12.dp),
                                    color = colors.danger.copy(alpha = 0.14f),
                                    border = BorderStroke(1.dp, colors.danger.copy(alpha = 0.45f)),
                                    modifier = Modifier.fillMaxWidth()
                                ) {
                                    Text(
                                        text = state.errorMessage.orEmpty(),
                                        color = colors.danger,
                                        fontSize = 12.sp,
                                        fontWeight = FontWeight.Bold,
                                        textAlign = TextAlign.Center,
                                        modifier = Modifier.padding(10.dp)
                                    )
                                }
                            }

                            if (state.isLoading) {
                                Box(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .weight(1f),
                                    contentAlignment = Alignment.Center
                                ) {
                                    Column(
                                        horizontalAlignment = Alignment.CenterHorizontally,
                                        verticalArrangement = Arrangement.spacedBy(10.dp)
                                    ) {
                                        CircularProgressIndicator(color = colors.cyan)
                                        Text(
                                            text = "جاري تحليل استهلاك التطبيقات...",
                                            color = colors.textMuted,
                                            fontSize = 12.sp
                                        )
                                    }
                                }
                            } else if (displayedApps.isEmpty()) {
                                CyberGlassCard(cornerRadius = 18.dp, contentPadding = 18.dp) {
                                    Text(
                                        text = "لا توجد تطبيقات مطابقة خلال هذه الفترة.",
                                        color = colors.textMuted,
                                        fontSize = 12.5.sp,
                                        textAlign = TextAlign.Center,
                                        modifier = Modifier.fillMaxWidth()
                                    )
                                }
                            } else {
                                LazyColumn(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .weight(1f),
                                    contentPadding = PaddingValues(bottom = 16.dp),
                                    verticalArrangement = Arrangement.spacedBy(8.dp)
                                ) {
                                    items(
                                        items = displayedApps,
                                        key = { "${it.uid}_${it.packageName}" }
                                    ) { item ->
                                        AppWifiUsageRowCard(
                                            item = item,
                                            onOpenDetails = { viewModel.openAppDetails(item) }
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        // Custom Date Range Picker Dialog
        if (showCustomRangeDialog) {
            CustomDateRangeDialog(
                onDismiss = { showCustomRangeDialog = false },
                onSelectRange = { startMs, endMs ->
                    showCustomRangeDialog = false
                    viewModel.onCustomRangeSelected(startMs, endMs)
                }
            )
        }

        // Per-App Details + Smart Alert Exclusion Modal
        state.selectedAppForDetails?.let { detailItem ->
            val isExcluded = detailItem.packageName in state.alertConfig.excludedPackages
            AppDetailsModalDialog(
                item = detailItem,
                isAlertExcluded = isExcluded,
                onToggleAlertExcluded = {
                    viewModel.togglePackageExcludedFromAlerts(detailItem.packageName)
                },
                onDismiss = viewModel::closeAppDetails
            )
        }
    }
}

@Composable
private fun SmartAlertStatusBar(
    severity: SmartAlertSeverity,
    hasNotificationPermission: Boolean,
    showAlertsPanel: Boolean,
    onToggleAlertsPanel: () -> Unit,
    onRequestNotificationPermission: () -> Unit
) {
    val colors = LocalNitroColors.current
    val severityColor = when (severity) {
        SmartAlertSeverity.NORMAL -> colors.emerald
        SmartAlertSeverity.HIGH -> colors.gold
        SmartAlertSeverity.RAPID_DRAIN -> Color(0xFFF97316)
        SmartAlertSeverity.QUOTA_LOW -> colors.danger
    }

    CyberGlassCard(
        cornerRadius = 16.dp,
        borderColor = severityColor.copy(alpha = 0.45f),
        contentPadding = 10.dp
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Row(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically,
                modifier = Modifier
                    .weight(1f)
                    .clickable(onClick = onToggleAlertsPanel)
            ) {
                Icon(
                    imageVector = if (severity == SmartAlertSeverity.NORMAL) Icons.Rounded.NotificationsActive else Icons.Rounded.WarningAmber,
                    contentDescription = null,
                    tint = severityColor,
                    modifier = Modifier.size(18.dp)
                )
                Column {
                    Text(
                        text = severity.arabicLabel,
                        color = severityColor,
                        fontSize = 11.5.sp,
                        fontWeight = FontWeight.Black
                    )
                    Text(
                        text = "مراقبة وإحصائيات استهلاك التطبيقات",
                        color = colors.textMuted,
                        fontSize = 10.sp
                    )
                }
            }

            Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                if (!hasNotificationPermission) {
                    Surface(
                        shape = RoundedCornerShape(8.dp),
                        color = colors.gold.copy(alpha = 0.18f),
                        border = BorderStroke(1.dp, colors.gold),
                        modifier = Modifier
                            .clip(RoundedCornerShape(8.dp))
                            .clickable(onClick = onRequestNotificationPermission)
                    ) {
                        Text(
                            text = "تفعيل الإشعارات",
                            color = colors.gold,
                            fontSize = 10.sp,
                            fontWeight = FontWeight.Bold,
                            modifier = Modifier.padding(horizontal = 8.dp, vertical = 5.dp)
                        )
                    }
                }
                Surface(
                    shape = RoundedCornerShape(8.dp),
                    color = if (showAlertsPanel) colors.cyan.copy(alpha = 0.2f) else colors.subCardFill,
                    border = BorderStroke(1.dp, if (showAlertsPanel) colors.cyan else colors.subCardBorder),
                    modifier = Modifier
                        .clip(RoundedCornerShape(8.dp))
                        .clickable(onClick = onToggleAlertsPanel)
                ) {
                    Text(
                        text = "التنبيهات",
                        color = if (showAlertsPanel) colors.cyan else colors.textSecondary,
                        fontSize = 10.sp,
                        fontWeight = FontWeight.Bold,
                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 5.dp)
                    )
                }
            }
        }
    }
}

@Composable
private fun SmartAlertSettingsPanel(
    config: SmartAlertConfig,
    historyCount: Int,
    latestAlertMessage: String?,
    onSaveConfig: (SmartAlertConfig) -> Unit,
    onClearHistory: () -> Unit
) {
    val colors = LocalNitroColors.current
    CyberGlassCard(cornerRadius = 16.dp, contentPadding = 12.dp) {
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text("تفعيل التنبيهات الذكية", color = colors.textPrimary, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                Switch(
                    checked = config.enabled,
                    onCheckedChange = { onSaveConfig(config.copy(enabled = it)) },
                    colors = SwitchDefaults.colors(checkedThumbColor = Color.White, checkedTrackColor = colors.cyan)
                )
            }

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text("مراقبة مستمرة في الخلفية", color = colors.textSecondary, fontSize = 11.5.sp)
                Switch(
                    checked = config.foregroundMonitorEnabled,
                    onCheckedChange = { onSaveConfig(config.copy(foregroundMonitorEnabled = it)) },
                    colors = SwitchDefaults.colors(checkedThumbColor = Color.White, checkedTrackColor = colors.emerald)
                )
            }

            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                listOf(100.0, 250.0, 500.0, 1024.0).forEach { mb ->
                    val selected = abs(config.thresholdMb - mb) < 1.0
                    Surface(
                        shape = RoundedCornerShape(8.dp),
                        color = if (selected) colors.cyan.copy(alpha = 0.2f) else colors.subCardFill,
                        border = BorderStroke(1.dp, if (selected) colors.cyan else colors.subCardBorder),
                        modifier = Modifier
                            .weight(1f)
                            .clip(RoundedCornerShape(8.dp))
                            .clickable { onSaveConfig(config.copy(thresholdMb = mb)) }
                    ) {
                        Text(
                            text = "${mb.toInt()} MB",
                            color = if (selected) colors.cyan else colors.textMuted,
                            fontSize = 10.sp,
                            textAlign = TextAlign.Center,
                            fontWeight = FontWeight.Bold,
                            modifier = Modifier.padding(vertical = 6.dp)
                        )
                    }
                }
            }

            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                listOf("low" to "حساسية منخفضة", "medium" to "متوسطة", "high" to "عالية").forEach { (key, label) ->
                    val selected = config.sensitivity == key
                    Surface(
                        shape = RoundedCornerShape(8.dp),
                        color = if (selected) colors.gold.copy(alpha = 0.2f) else colors.subCardFill,
                        border = BorderStroke(1.dp, if (selected) colors.gold else colors.subCardBorder),
                        modifier = Modifier
                            .weight(1f)
                            .clip(RoundedCornerShape(8.dp))
                            .clickable { onSaveConfig(config.copy(sensitivity = key)) }
                    ) {
                        Text(
                            text = label,
                            color = if (selected) colors.gold else colors.textMuted,
                            fontSize = 10.sp,
                            textAlign = TextAlign.Center,
                            fontWeight = FontWeight.Bold,
                            modifier = Modifier.padding(vertical = 6.dp)
                        )
                    }
                }
            }

            if (!latestAlertMessage.isNullOrBlank()) {
                Text(
                    text = "آخر تنبيه ($historyCount): $latestAlertMessage",
                    color = colors.gold,
                    fontSize = 10.5.sp
                )
            }
            if (historyCount > 0) {
                TextButton(onClick = onClearHistory) {
                    Text("مسح سجل التنبيهات ($historyCount)", color = colors.danger, fontSize = 11.sp)
                }
            }
        }
    }
}

@Composable
private fun AppWifiUsageRowCard(
    item: AppWifiUsageItem,
    onOpenDetails: () -> Unit
) {
    val colors = LocalNitroColors.current
    val pctFraction = (item.percentOfTotal / 100f).coerceIn(0.02f, 1f)

    CyberGlassCard(
        cornerRadius = 18.dp,
        borderColor = colors.subCardBorder,
        contentPadding = 12.dp,
        modifier = Modifier.clickable(onClick = onOpenDetails)
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(10.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Surface(
                shape = RoundedCornerShape(14.dp),
                color = colors.subCardFill,
                border = BorderStroke(1.dp, colors.subCardBorder),
                modifier = Modifier.size(46.dp)
            ) {
                Box(contentAlignment = Alignment.Center, modifier = Modifier.padding(6.dp)) {
                    if (item.icon != null) {
                        Image(
                            bitmap = item.icon,
                            contentDescription = item.appName,
                            modifier = Modifier
                                .fillMaxSize()
                                .clip(RoundedCornerShape(10.dp))
                        )
                    } else {
                        Icon(
                            imageVector = Icons.Rounded.Android,
                            contentDescription = null,
                            tint = colors.cyan,
                            modifier = Modifier.size(24.dp)
                        )
                    }
                }
            }

            Column(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(4.dp)
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        text = item.appName,
                        color = colors.textPrimary,
                        fontSize = 13.sp,
                        fontWeight = FontWeight.ExtraBold,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f)
                    )
                    Spacer(modifier = Modifier.width(6.dp))
                    Text(
                        text = HotspotLogic.toArabicBytes(item.totalBytes),
                        color = colors.cyan,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Black
                    )
                }

                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(5.dp)
                        .clip(CircleShape)
                        .background(colors.trackBg)
                ) {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth(pctFraction)
                            .fillMaxHeight()
                            .clip(CircleShape)
                            .background(
                                Brush.horizontalGradient(
                                    colors = listOf(colors.cyan, colors.gold)
                                )
                            )
                    )
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Row(horizontalArrangement = Arrangement.spacedBy(2.dp), verticalAlignment = Alignment.CenterVertically) {
                            Icon(Icons.Rounded.ArrowDownward, contentDescription = null, tint = colors.emerald, modifier = Modifier.size(11.dp))
                            Text(HotspotLogic.toArabicBytes(item.rxBytes), color = colors.textMuted, fontSize = 10.sp)
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(2.dp), verticalAlignment = Alignment.CenterVertically) {
                            Icon(Icons.Rounded.ArrowUpward, contentDescription = null, tint = colors.gold, modifier = Modifier.size(11.dp))
                            Text(HotspotLogic.toArabicBytes(item.txBytes), color = colors.textMuted, fontSize = 10.sp)
                        }
                        item.growthPercent?.let { growth ->
                            val isUp = growth >= 0f
                            Row(horizontalArrangement = Arrangement.spacedBy(2.dp), verticalAlignment = Alignment.CenterVertically) {
                                Icon(
                                    imageVector = if (isUp) Icons.Rounded.TrendingUp else Icons.Rounded.TrendingDown,
                                    contentDescription = null,
                                    tint = if (isUp) colors.gold else colors.emerald,
                                    modifier = Modifier.size(11.dp)
                                )
                                Text(
                                    text = "${if (isUp) "+" else ""}${growth.roundToInt()}%",
                                    color = if (isUp) colors.gold else colors.emerald,
                                    fontSize = 10.sp,
                                    fontWeight = FontWeight.Bold
                                )
                            }
                        }
                    }

                    Text(
                        text = "${item.percentOfTotal.roundToInt()}%",
                        color = colors.gold,
                        fontSize = 10.5.sp,
                        fontWeight = FontWeight.Bold,
                        fontFamily = FontFamily.Monospace
                    )
                }
            }
        }
    }
}

@Composable
private fun AppDetailsModalDialog(
    item: AppWifiUsageItem,
    isAlertExcluded: Boolean,
    onToggleAlertExcluded: () -> Unit,
    onDismiss: () -> Unit
) {
    val colors = LocalNitroColors.current

    Dialog(onDismissRequest = onDismiss) {
        GlassDockContainer(cornerRadius = 24.dp, contentPadding = 16.dp) {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(item.appName, color = colors.textPrimary, fontSize = 15.sp, fontWeight = FontWeight.Black)
                        Text(item.packageName, color = colors.textMuted, fontSize = 10.5.sp, fontFamily = FontFamily.Monospace)
                    }
                    Surface(
                        shape = RoundedCornerShape(10.dp),
                        color = colors.subCardFill,
                        modifier = Modifier
                            .size(36.dp)
                            .clip(RoundedCornerShape(10.dp))
                            .clickable(onClick = onDismiss)
                    ) {
                        Box(contentAlignment = Alignment.Center) {
                            Icon(Icons.Rounded.Close, contentDescription = "إغلاق", tint = colors.cyan, modifier = Modifier.size(18.dp))
                        }
                    }
                }

                HorizontalDivider(color = colors.divider)

                CyberGlassCard(cornerRadius = 14.dp, contentPadding = 10.dp) {
                    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        DetailStatRow("واي فاي (استلام / إرسال)", "${HotspotLogic.toArabicBytes(item.wifiRxBytes)} / ${HotspotLogic.toArabicBytes(item.wifiTxBytes)}", colors.cyan)
                        DetailStatRow("بيانات الجوال (استلام / إرسال)", "${HotspotLogic.toArabicBytes(item.mobileRxBytes)} / ${HotspotLogic.toArabicBytes(item.mobileTxBytes)}", NitroPalette.VioletShield)
                        DetailStatRow("الفترة السابقة", HotspotLogic.toArabicBytes(item.previousPeriodBytes), colors.textSecondary)
                        item.growthPercent?.let { g ->
                            DetailStatRow("التغير مقارنة بالفترة السابقة", "${if (g >= 0f) "+" else ""}${g.roundToInt()}%", if (g >= 0f) colors.gold else colors.emerald)
                        }
                    }
                }

                CyberGlassCard(cornerRadius = 14.dp, contentPadding = 10.dp) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("استثناء من التنبيهات الذكية", color = colors.textPrimary, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                            Text("عدم إصدار تنبيه عند ارتفاع استهلاك هذا التطبيق", color = colors.textMuted, fontSize = 10.sp)
                        }
                        Switch(
                            checked = isAlertExcluded,
                            onCheckedChange = { onToggleAlertExcluded() },
                            colors = SwitchDefaults.colors(checkedThumbColor = Color.White, checkedTrackColor = colors.gold)
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun DetailStatRow(label: String, value: String, valueColor: Color) {
    val colors = LocalNitroColors.current
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
    ) {
        Text(label, color = colors.textMuted, fontSize = 11.sp)
        Text(value, color = valueColor, fontSize = 11.5.sp, fontWeight = FontWeight.Bold)
    }
}

@Composable
private fun CustomDateRangeDialog(
    onDismiss: () -> Unit,
    onSelectRange: (Long, Long) -> Unit
) {
    val context = LocalContext.current
    val colors = LocalNitroColors.current
    val now = System.currentTimeMillis()
    var startMillis by remember { mutableStateOf(now - 24L * 60L * 60L * 1000L) }
    var endMillis by remember { mutableStateOf(now) }
    val dateFmt = remember { SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.US) }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("تحديد فترة مخصصة", fontWeight = FontWeight.Black) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("اختر نطاقاً سريعاً أو حدد التواريخ من النظام:", fontSize = 12.sp, color = colors.textSecondary)
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    listOf(
                        "6 ساعات" to (6L * 3600_000L),
                        "24 ساعة" to (24L * 3600_000L),
                        "3 أيام" to (3L * 24L * 3600_000L)
                    ).forEach { (label, span) ->
                        Surface(
                            shape = RoundedCornerShape(8.dp),
                            color = colors.subCardFill,
                            border = BorderStroke(1.dp, colors.cyan.copy(alpha = 0.4f)),
                            modifier = Modifier
                                .weight(1f)
                                .clip(RoundedCornerShape(8.dp))
                                .clickable {
                                    val t = System.currentTimeMillis()
                                    onSelectRange(t - span, t)
                                }
                        ) {
                            Text(label, color = colors.cyan, fontSize = 11.sp, textAlign = TextAlign.Center, modifier = Modifier.padding(vertical = 8.dp))
                        }
                    }
                }
                Text("من: ${dateFmt.format(Date(startMillis))}", fontSize = 11.sp, color = colors.textPrimary)
                TextButton(onClick = {
                    val cal = Calendar.getInstance().apply { timeInMillis = startMillis }
                    DatePickerDialog(context, { _, y, m, d ->
                        cal.set(y, m, d, 0, 0, 0)
                        startMillis = cal.timeInMillis
                    }, cal.get(Calendar.YEAR), cal.get(Calendar.MONTH), cal.get(Calendar.DAY_OF_MONTH)).show()
                }) {
                    Text("اختيار تاريخ البداية", color = colors.cyan)
                }
                Text("إلى: ${dateFmt.format(Date(endMillis))}", fontSize = 11.sp, color = colors.textPrimary)
                TextButton(onClick = {
                    val cal = Calendar.getInstance().apply { timeInMillis = endMillis }
                    DatePickerDialog(context, { _, y, m, d ->
                        cal.set(y, m, d, 23, 59, 59)
                        endMillis = cal.timeInMillis
                    }, cal.get(Calendar.YEAR), cal.get(Calendar.MONTH), cal.get(Calendar.DAY_OF_MONTH)).show()
                }) {
                    Text("اختيار تاريخ النهاية", color = colors.gold)
                }
            }
        },
        confirmButton = {
            TextButton(onClick = { onSelectRange(startMillis, endMillis) }) {
                Text("تطبيق الفترة", color = colors.emerald, fontWeight = FontWeight.Bold)
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) {
                Text("إلغاء", color = colors.textMuted)
            }
        }
    )
}

@Composable
private fun UsageSessionsSection(
    sessions: List<UsageSessionSummary>,
    selectedSession: UsageSessionSummary?,
    snapshots: List<com.nitro.hotspot.data.local.UsageSessionAppSnapshotEntity>,
    onSelectSession: (UsageSessionSummary) -> Unit,
    onCloseSessionDetails: () -> Unit,
    modifier: Modifier = Modifier
) {
    val colors = LocalNitroColors.current
    val fmt = remember { SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.US) }

    if (selectedSession != null) {
        Column(modifier = modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            CyberGlassCard(cornerRadius = 16.dp, contentPadding = 12.dp) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column {
                        Text("جلسة الكرت ${HotspotLogic.hideHalfCard(selectedSession.voucherCode)}", color = colors.textPrimary, fontSize = 13.5.sp, fontWeight = FontWeight.Black)
                        Text("الإجمالي: ${HotspotLogic.toArabicBytes(selectedSession.totalBytes)}", color = colors.cyan, fontSize = 11.5.sp)
                    }
                    TextButton(onClick = onCloseSessionDetails) {
                        Text("عودة للجلسات", color = colors.gold)
                    }
                }
            }
            LazyColumn(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                items(snapshots, key = { it.id }) { snap ->
                    CyberGlassCard(cornerRadius = 14.dp, contentPadding = 10.dp) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Text(snap.appName, color = colors.textPrimary, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                            Text(HotspotLogic.toArabicBytes(snap.totalBytes), color = colors.cyan, fontSize = 12.sp, fontWeight = FontWeight.Black)
                        }
                    }
                }
            }
        }
    } else if (sessions.isEmpty()) {
        CyberGlassCard(cornerRadius = 18.dp, contentPadding = 18.dp) {
            Text(
                text = "لا توجد جلسات اتصال مسجّلة بعد. ستُحفظ كل جلسة تلقائياً عند تسجيل الدخول بالكرت.",
                color = colors.textMuted,
                fontSize = 12.sp,
                textAlign = TextAlign.Center,
                modifier = Modifier.fillMaxWidth()
            )
        }
    } else {
        LazyColumn(
            modifier = modifier.fillMaxWidth(),
            contentPadding = PaddingValues(bottom = 16.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            items(sessions, key = { it.id }) { session ->
                CyberGlassCard(
                    cornerRadius = 16.dp,
                    borderColor = if (session.isActive) colors.emerald.copy(alpha = 0.55f) else colors.subCardBorder,
                    contentPadding = 12.dp,
                    modifier = Modifier.clickable { onSelectSession(session) }
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = "كرت ${HotspotLogic.hideHalfCard(session.voucherCode)} ${if (session.isActive) "• نشطة" else ""}",
                                color = if (session.isActive) colors.emerald else colors.textPrimary,
                                fontSize = 13.sp,
                                fontWeight = FontWeight.Black
                            )
                            Text(
                                text = "بدء: ${fmt.format(Date(session.startTimeMillis))}",
                                color = colors.textMuted,
                                fontSize = 10.5.sp
                            )
                            if (session.topAppName.isNotBlank()) {
                                Text(
                                    text = "الأعلى استهلاكاً: ${session.topAppName}",
                                    color = colors.gold,
                                    fontSize = 10.5.sp
                                )
                            }
                        }
                        Text(
                            text = HotspotLogic.toArabicBytes(session.totalBytes),
                            color = colors.cyan,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Black
                        )
                    }
                }
            }
        }
    }
}
