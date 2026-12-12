package com.nitro.hotspot.ui.screens.admin

import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.AdminPanelSettings
import androidx.compose.material.icons.rounded.ArrowBack
import androidx.compose.material.icons.rounded.Dashboard
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.Star
import androidx.compose.material.icons.rounded.StarBorder
import androidx.compose.material.icons.rounded.WarningAmber
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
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
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.nitro.hotspot.data.model.AdCampaign
import com.nitro.hotspot.data.model.HapticStyle
import com.nitro.hotspot.ui.components.GlassDockContainer
import com.nitro.hotspot.ui.components.NitroAmbientBackground
import com.nitro.hotspot.ui.components.NitroCyberEmblem
import com.nitro.hotspot.ui.theme.LocalNitroColors
import com.nitro.hotspot.ui.theme.NitroPalette
import com.nitro.hotspot.utils.AdminBackStep
import com.nitro.hotspot.utils.AdminControlHubMath
import com.nitro.hotspot.utils.AndroidSystemBridge
import com.nitro.hotspot.utils.HybridSyncMath
import com.nitro.hotspot.viewmodel.AdminDashboardTab
import com.nitro.hotspot.viewmodel.AdminViewModel
import java.text.SimpleDateFormat
import java.util.Locale

@Composable
fun AdminDashboardScreen(
    viewModel: AdminViewModel,
    siteName: String,
    onBack: () -> Unit,
    onOpenAdminMenu: (() -> Unit)? = null,
    adminMenuContent: (@Composable () -> Unit)? = null
) {
    val state by viewModel.uiState.collectAsStateWithLifecycle()
    val colors = LocalNitroColors.current
    val context = LocalContext.current
    val clipboard = LocalClipboardManager.current
    val dateFmt = remember { SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.US) }

    var showOfflineImportDialog by remember { mutableStateOf(false) }
    var showAddPrizeDialog by remember { mutableStateOf(false) }
    var showExportBakDialog by remember { mutableStateOf(false) }
    var showRestoreBakDialog by remember { mutableStateOf(false) }
    var showResetDbDialog by remember { mutableStateOf(false) }
    var showCleanupLegacyConfirmDialog by remember { mutableStateOf(false) }
    var showAdEditorDialog by remember { mutableStateOf(false) }
    var editingAd by remember { mutableStateOf<AdCampaign?>(null) }
    var pendingDeleteAd by remember { mutableStateOf<AdCampaign?>(null) }

    val handleHeaderOrSystemBack = {
        when (
            AdminControlHubMath.resolveBackStep(
                hasSelectedThread = state.selectedThread != null,
                isControlHubVisible = state.isControlHubVisible
            )
        ) {
            AdminBackStep.CLEAR_THREAD -> viewModel.selectThread(null)
            AdminBackStep.RETURN_TO_HUB -> viewModel.openControlHub()
            AdminBackStep.EXIT_TO_HOME -> onBack()
        }
    }

    BackHandler(
        enabled = state.isVerifiedAdmin && (state.selectedThread != null || !state.isControlHubVisible)
    ) {
        handleHeaderOrSystemBack()
    }

    CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Rtl) {
        NitroAmbientBackground {
            Column(modifier = Modifier.fillMaxSize()) {
                // Pure black header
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
                        Box(modifier = Modifier.align(Alignment.CenterStart)) {
                            Surface(
                                shape = RoundedCornerShape(12.dp),
                                color = if (onOpenAdminMenu != null) colors.gold.copy(alpha = 0.14f) else Color.Transparent,
                                border = if (onOpenAdminMenu != null) BorderStroke(1.dp, colors.gold.copy(alpha = 0.45f)) else null,
                                modifier = Modifier
                                    .clip(RoundedCornerShape(12.dp))
                                    .then(
                                        if (onOpenAdminMenu != null) {
                                            Modifier.clickable {
                                                AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                                                onOpenAdminMenu()
                                            }
                                        } else {
                                            Modifier
                                        }
                                    )
                            ) {
                                Row(
                                    modifier = Modifier.padding(
                                        horizontal = if (onOpenAdminMenu != null) 10.dp else 2.dp,
                                        vertical = 8.dp
                                    ),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                                ) {
                                    Icon(
                                        imageVector = Icons.Rounded.AdminPanelSettings,
                                        contentDescription = null,
                                        tint = colors.gold,
                                        modifier = Modifier.size(18.dp)
                                    )
                                    Text(
                                        text = "لوحة MT",
                                        color = colors.gold,
                                        fontSize = 13.sp,
                                        fontWeight = FontWeight.Black
                                    )
                                }
                            }
                            adminMenuContent?.invoke()
                        }

                        NitroCyberEmblem(
                            siteName = siteName,
                            modifier = Modifier.align(Alignment.Center),
                            width = 110.dp,
                            height = 44.dp
                        )

                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            color = Color(0x14FFFFFF),
                            border = BorderStroke(1.dp, colors.cyan.copy(alpha = 0.45f)),
                            modifier = Modifier
                                .align(Alignment.CenterEnd)
                                .defaultMinSize(minHeight = 42.dp)
                                .clip(RoundedCornerShape(12.dp))
                                .clickable {
                                    AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                                    handleHeaderOrSystemBack()
                                }
                        ) {
                            Row(
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 8.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(4.dp)
                            ) {
                                Text(
                                    text = if (!state.isControlHubVisible && state.selectedThread == null) "لوحة التحكم" else "رجوع",
                                    color = colors.cyan,
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.Bold
                                )
                                Icon(
                                    imageVector = Icons.Rounded.ArrowBack,
                                    contentDescription = "رجوع",
                                    tint = colors.cyan,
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
                    if (!state.isVerifiedAdmin) {
                        Column(
                            modifier = Modifier
                                .widthIn(max = 520.dp)
                                .padding(24.dp),
                            horizontalAlignment = Alignment.CenterHorizontally
                        ) {
                            GlassDockContainer(cornerRadius = 24.dp, contentPadding = 20.dp) {
                                Column(
                                    horizontalAlignment = Alignment.CenterHorizontally,
                                    verticalArrangement = Arrangement.spacedBy(10.dp),
                                    modifier = Modifier.fillMaxWidth()
                                ) {
                                    Icon(
                                        imageVector = Icons.Rounded.Lock,
                                        contentDescription = null,
                                        tint = colors.danger,
                                        modifier = Modifier.size(36.dp)
                                    )
                                    Text(
                                        text = "هذه اللوحة مخصصة لحساب الإدارة (MT) فقط",
                                        color = colors.danger,
                                        fontSize = 15.sp,
                                        fontWeight = FontWeight.Black,
                                        textAlign = TextAlign.Center
                                    )
                                    Text(
                                        text = "الوصول محمي بمصادقة المدير الموثق وربط الجهاز عبر Keystore ولا يُمنح للمشتركين.",
                                        color = colors.textMuted,
                                        fontSize = 12.sp,
                                        textAlign = TextAlign.Center
                                    )
                                }
                            }
                        }
                    } else if (state.selectedThread != null) {
                        AdminThreadDetailPane(
                            state = state,
                            onReplyChange = viewModel::onReplyInputChange,
                            onSendReply = {
                                AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                                viewModel.sendReply()
                            }
                        )
                    } else {
                        Column(
                            modifier = Modifier
                                .widthIn(max = 640.dp)
                                .fillMaxSize()
                                .navigationBarsPadding()
                                .padding(horizontal = 12.dp, vertical = 10.dp),
                            verticalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            // 7-KPI Summary Strip
                            AdminKpiStrip(state = state)

                            if (!state.feedbackMessage.isNullOrBlank()) {
                                Surface(
                                    shape = RoundedCornerShape(10.dp),
                                    color = colors.gold.copy(alpha = 0.14f),
                                    border = BorderStroke(1.dp, colors.gold.copy(alpha = 0.45f)),
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .clickable { viewModel.dismissFeedback() }
                                ) {
                                    Text(
                                        text = state.feedbackMessage.orEmpty(),
                                        color = colors.gold,
                                        fontSize = 11.5.sp,
                                        fontWeight = FontWeight.Bold,
                                        modifier = Modifier.padding(10.dp)
                                    )
                                }
                            }

                            AnimatedContent(
                                targetState = Pair(state.isControlHubVisible, state.selectedTab),
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .weight(1f),
                                transitionSpec = {
                                    (fadeIn() + slideInVertically { it / 16 }) togetherWith
                                        (fadeOut() + slideOutVertically { -it / 20 })
                                },
                                label = "AdminHubSectionTransition"
                            ) { (isHubVisible, activeTab) ->
                                if (isHubVisible) {
                                    AdminControlHubGrid(
                                        state = state,
                                        onSelectTab = { tab ->
                                            AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                                            viewModel.selectTab(tab)
                                        },
                                        onTogglePinTab = { tab ->
                                            AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                                            viewModel.togglePinnedTab(tab)
                                        },
                                        modifier = Modifier.fillMaxSize()
                                    )
                                } else {
                                    val isTabPinned = activeTab in state.pinnedTabs
                                    Column(
                                        modifier = Modifier.fillMaxSize(),
                                        verticalArrangement = Arrangement.spacedBy(8.dp)
                                    ) {
                                        Surface(
                                            shape = RoundedCornerShape(14.dp),
                                            color = colors.subCardFill,
                                            border = BorderStroke(1.dp, colors.cyan.copy(alpha = 0.35f)),
                                            modifier = Modifier.fillMaxWidth()
                                        ) {
                                            Row(
                                                modifier = Modifier
                                                    .fillMaxWidth()
                                                    .padding(horizontal = 12.dp, vertical = 9.dp),
                                                horizontalArrangement = Arrangement.SpaceBetween,
                                                verticalAlignment = Alignment.CenterVertically
                                            ) {
                                                Row(
                                                    verticalAlignment = Alignment.CenterVertically,
                                                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                                                    modifier = Modifier.weight(1f)
                                                ) {
                                                    Icon(
                                                        imageVector = adminControlSectionIcon(activeTab),
                                                        contentDescription = null,
                                                        tint = colors.cyan,
                                                        modifier = Modifier.size(18.dp)
                                                    )
                                                    Text(
                                                        text = activeTab.label,
                                                        color = colors.textPrimary,
                                                        fontSize = 13.sp,
                                                        fontWeight = FontWeight.Black,
                                                        maxLines = 1,
                                                        overflow = TextOverflow.Ellipsis
                                                    )
                                                }
                                                Row(
                                                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                                                    verticalAlignment = Alignment.CenterVertically
                                                ) {
                                                    Surface(
                                                        shape = RoundedCornerShape(10.dp),
                                                        color = if (isTabPinned) colors.gold.copy(alpha = 0.20f) else if (colors.isDark) Color.White.copy(alpha = 0.05f) else Color(0xFFF1F5F9),
                                                        border = BorderStroke(
                                                            1.dp,
                                                            if (isTabPinned) colors.gold.copy(alpha = 0.55f) else colors.divider
                                                        ),
                                                        modifier = Modifier
                                                            .clip(RoundedCornerShape(10.dp))
                                                            .clickable {
                                                                AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                                                                viewModel.togglePinnedTab(activeTab)
                                                            }
                                                    ) {
                                                        Box(
                                                            modifier = Modifier.padding(horizontal = 8.dp, vertical = 6.dp),
                                                            contentAlignment = Alignment.Center
                                                        ) {
                                                            Icon(
                                                                imageVector = if (isTabPinned) Icons.Rounded.Star else Icons.Rounded.StarBorder,
                                                                contentDescription = if (isTabPinned) "إزالة من المفضلة" else "تثبيت في القائمة السفلية",
                                                                tint = if (isTabPinned) colors.gold else colors.textMuted,
                                                                modifier = Modifier.size(16.dp)
                                                            )
                                                        }
                                                    }
                                                    Surface(
                                                        shape = RoundedCornerShape(10.dp),
                                                        color = colors.cyan.copy(alpha = 0.14f),
                                                        border = BorderStroke(1.dp, colors.cyan.copy(alpha = 0.35f)),
                                                        modifier = Modifier
                                                            .clip(RoundedCornerShape(10.dp))
                                                            .clickable {
                                                                AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                                                                viewModel.openControlHub()
                                                            }
                                                    ) {
                                                        Row(
                                                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
                                                            verticalAlignment = Alignment.CenterVertically,
                                                            horizontalArrangement = Arrangement.spacedBy(4.dp)
                                                        ) {
                                                            Icon(
                                                                imageVector = Icons.Rounded.Dashboard,
                                                                contentDescription = null,
                                                                tint = colors.cyan,
                                                                modifier = Modifier.size(14.dp)
                                                            )
                                                            Text(
                                                                text = "كل الأقسام",
                                                                color = colors.cyan,
                                                                fontSize = 11.sp,
                                                                fontWeight = FontWeight.Black
                                                            )
                                                        }
                                                    }
                                                }
                                            }
                                        }

                                        when (activeTab) {
                                            AdminDashboardTab.NOTIFICATIONS -> {
                                                AdminNotificationsTab(
                                                    state = state,
                                                    dateFmt = dateFmt,
                                                    onOpenTab = viewModel::selectTab,
                                                    onMarkEntryRead = viewModel::markNotificationRead,
                                                    onMarkAllRead = viewModel::markAllNotificationsRead,
                                                    onResetAll = viewModel::resetAllNotifications,
                                                    modifier = Modifier.weight(1f)
                                                )
                                            }

                                            AdminDashboardTab.USERS -> {
                                                AdminUsersTab(
                                                    state = state,
                                                    dateFmt = dateFmt,
                                                    onSearchChange = viewModel::onSearchQueryChange,
                                                    onSelectFilter = viewModel::selectCustomerFilter,
                                                    onSyncNow = {
                                                        AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                                                        viewModel.syncCustomersNow()
                                                    },
                                                    onExportBundle = {
                                                        AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                                                        viewModel.exportOfflineBundle()
                                                    },
                                                    onOpenImportDialog = { showOfflineImportDialog = true },
                                                    onAdjustAttempts = viewModel::adjustUserGameAttempts,
                                                    onToggleSoftDelete = viewModel::toggleUserSoftDelete,
                                                    onPermanentDelete = viewModel::permanentlyDeleteUser,
                                                    onMessageCustomer = viewModel::openChatWithCustomer,
                                                    modifier = Modifier.weight(1f)
                                                )
                                            }

                                            AdminDashboardTab.WINNERS -> {
                                                AdminWinnersTab(
                                                    state = state,
                                                    dateFmt = dateFmt,
                                                    onSelectSubTab = viewModel::selectWinnersSubTab,
                                                    onSearchChange = viewModel::onWinnerSearchQueryChange,
                                                    onFromDateChange = viewModel::onWinnerFromDateChange,
                                                    onToDateChange = viewModel::onWinnerToDateChange,
                                                    onSelectStatusFilter = viewModel::selectWinnerStatusFilter,
                                                    onResetFilters = viewModel::resetWinnerFilters,
                                                    onUpdateDeliveryStatus = viewModel::updateWinnerDeliveryStatus,
                                                    onDeleteWinners = viewModel::deleteWheelWinners,
                                                    modifier = Modifier.weight(1f)
                                                )
                                            }

                                            AdminDashboardTab.PRIZES -> {
                                                AdminPrizesTab(
                                                    state = state,
                                                    onOpenAddPrize = { showAddPrizeDialog = true },
                                                    onTogglePrizeStatus = viewModel::togglePrizeStatus,
                                                    onDeletePrizes = viewModel::deletePrizeVouchers,
                                                    modifier = Modifier.weight(1f)
                                                )
                                            }

                                            AdminDashboardTab.INBOX -> {
                                                AdminInboxTab(
                                                    state = state,
                                                    onSelectThread = { thread ->
                                                        AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                                                        viewModel.selectThread(thread)
                                                    },
                                                    modifier = Modifier.weight(1f)
                                                )
                                            }

                                            AdminDashboardTab.ADS -> {
                                                AdminAdsControlTab(
                                                    state = state,
                                                    onOpenAddAd = {
                                                        editingAd = null
                                                        showAdEditorDialog = true
                                                    },
                                                    onEditAd = { ad ->
                                                        editingAd = ad
                                                        showAdEditorDialog = true
                                                    },
                                                    onToggleEnabled = viewModel::toggleAdEnabled,
                                                    onToggleArchive = viewModel::setAdArchived,
                                                    onRequestDelete = { ad -> pendingDeleteAd = ad },
                                                    modifier = Modifier.weight(1f)
                                                )
                                            }

                                            AdminDashboardTab.WHEEL_CONTROL -> {
                                                AdminWheelControlTab(
                                                    governance = state.wheelGovernance,
                                                    isBusy = state.isBusy,
                                                    onSave = viewModel::saveWheelGovernance,
                                                    modifier = Modifier.weight(1f)
                                                )
                                            }

                                            AdminDashboardTab.DROPDOWN_CONTENT -> {
                                                AdminDropdownContentTab(
                                                    config = state.portalConfig,
                                                    isBusy = state.isBusy,
                                                    onSave = viewModel::saveDropdownContent,
                                                    onResetDefaults = viewModel::resetDropdownContentToDefaults,
                                                    modifier = Modifier.weight(1f)
                                                )
                                            }

                                            AdminDashboardTab.DATABASE -> {
                                                AdminDatabaseControlTab(
                                                    state = state,
                                                    dateFmt = dateFmt,
                                                    onRefreshMetrics = viewModel::refreshDatabaseMetrics,
                                                    onRefreshAdAnalytics = viewModel::refreshAdAnalytics,
                                                    onSelectAdPeriod = viewModel::selectAdAnalyticsPeriod,
                                                    onRun25Cleanup = viewModel::runOldest25PercentCleanup,
                                                    onCleanupRelay = viewModel::cleanupRelayQueue,
                                                    onUpdateRelayTtl = viewModel::updateRelayTtl,
                                                    onOpenExportBak = { showExportBakDialog = true },
                                                    onOpenRestoreBak = { showRestoreBakDialog = true },
                                                    onOpenResetDb = { showResetDbDialog = true },
                                                    onInspectLegacy = viewModel::inspectLegacyCloud,
                                                    onMigrateLegacy = viewModel::migrateLegacyCloudToLocal,
                                                    onOpenCleanupLegacyConfirm = { showCleanupLegacyConfirmDialog = true },
                                                    modifier = Modifier.weight(1f)
                                                )
                                            }

                                            AdminDashboardTab.TOP_CONSUMERS -> {
                                                AdminTopConsumersTab(
                                                    customers = state.localCustomers,
                                                    voucherUsages = state.customerVoucherUsages,
                                                    weeklyArchives = state.weeklyTopConsumerArchives,
                                                    lastUpdatedAtMillis = state.topConsumersLastUpdatedAtMillis,
                                                    isBusy = state.isBusy,
                                                    dateFmt = dateFmt,
                                                    onRefresh = viewModel::refreshTopConsumersNow,
                                                    onApplyAuditedCorrection = viewModel::applyAuditedWeeklyCorrection,
                                                    weeklyShowcase = state.weeklyWinnerShowcase,
                                                    weeklyRewardConfig = state.weeklyRewardConfig,
                                                    weeklyPrizeCodes = state.weeklyPrizeCodes,
                                                    weeklyDeliveries = state.weeklyDeliveries,
                                                    onToggleHomeWinnerVisibility = viewModel::toggleHomeWinnerVisibility,
                                                    onSaveWeeklyRewardConfig = viewModel::saveWeeklyRewardConfig,
                                                    onAddBulkWeeklyPrizeCodes = viewModel::addBulkWeeklyPrizeCodes,
                                                    onDeleteWeeklyPrizeCode = viewModel::deleteWeeklyPrizeCode,
                                                    onSendWeeklyPrizeNow = viewModel::sendWeeklyPrizeNow,
                                                    modifier = Modifier.weight(1f)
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

    // Export Offline Bundle Result Dialog
    if (!state.offlineBundleJson.isNullOrBlank()) {
        AlertDialog(
            onDismissRequest = viewModel::clearExportedBlobs,
            title = { Text("حزمة المزامنة المحلية NITRO-SYNC-V1", fontWeight = FontWeight.Black) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(
                        text = "انسخ الحزمة التالية لنقلها إلى الجهاز الآخر دون الحاجة للإنترنت:",
                        fontSize = 12.sp
                    )
                    Surface(
                        shape = RoundedCornerShape(10.dp),
                        color = colors.subCardFill,
                        border = BorderStroke(1.dp, colors.subCardBorder)
                    ) {
                        Text(
                            text = state.offlineBundleJson.orEmpty().take(900) +
                                if ((state.offlineBundleJson?.length ?: 0) > 900) "\n... (نسخ الكل)" else "",
                            fontSize = 10.sp,
                            fontFamily = FontFamily.Monospace,
                            maxLines = 8,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.padding(10.dp)
                        )
                    }
                }
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        clipboard.setText(AnnotatedString(state.offlineBundleJson.orEmpty()))
                        viewModel.clearExportedBlobs()
                    }
                ) {
                    Text("نسخ الحزمة وإغلاق", fontWeight = FontWeight.Black)
                }
            },
            dismissButton = {
                TextButton(onClick = viewModel::clearExportedBlobs) {
                    Text("إغلاق")
                }
            }
        )
    }

    // Import Offline Bundle Dialog
    if (showOfflineImportDialog) {
        var rawJson by remember { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { showOfflineImportDialog = false },
            title = { Text("استيراد حزمة NITRO-SYNC-V1", fontWeight = FontWeight.Black) },
            text = {
                OutlinedTextField(
                    value = rawJson,
                    onValueChange = { rawJson = it },
                    placeholder = { Text("ألصق نص JSON الخاص بالحزمة...") },
                    minLines = 4,
                    maxLines = 8,
                    modifier = Modifier.fillMaxWidth()
                )
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        if (rawJson.isNotBlank()) {
                            viewModel.importOfflineBundle(rawJson)
                            showOfflineImportDialog = false
                        }
                    }
                ) {
                    Text("استيراد ودمج", fontWeight = FontWeight.Black)
                }
            },
            dismissButton = {
                TextButton(onClick = { showOfflineImportDialog = false }) { Text("إلغاء") }
            }
        )
    }

    // Add Encrypted Prize Dialog (Dual Pool: GAME_PRIZE vs NEW_USER_WELCOME)
    if (showAddPrizeDialog) {
        var prizeCategory by remember { mutableStateOf("GAME_PRIZE") }
        var code by remember { mutableStateOf("") }
        var profile by remember { mutableStateOf("نيترو هدية 1 جيجا · 4M") }
        var notes by remember { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { showAddPrizeDialog = false },
            title = { Text("تغذية مخزون كروت الجوائز (مشفّر AES-GCM)", fontWeight = FontWeight.Black, fontSize = 14.sp) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        val isGame = prizeCategory == "GAME_PRIZE"
                        Surface(
                            shape = RoundedCornerShape(10.dp),
                            color = if (isGame) colors.cyan.copy(alpha = 0.2f) else colors.subCardFill,
                            border = BorderStroke(1.dp, if (isGame) colors.cyan else colors.subCardBorder),
                            modifier = Modifier
                                .weight(1f)
                                .defaultMinSize(minHeight = 40.dp)
                                .clip(RoundedCornerShape(10.dp))
                                .clickable {
                                    prizeCategory = "GAME_PRIZE"
                                    if (profile.isBlank() || profile.contains("ترحيب")) {
                                        profile = "نيترو هدية 1 جيجا · 4M"
                                    }
                                }
                        ) {
                            Box(contentAlignment = Alignment.Center, modifier = Modifier.padding(horizontal = 6.dp, vertical = 8.dp)) {
                                Text(
                                    text = "جوائز اللعبة",
                                    color = if (isGame) colors.cyan else colors.textSecondary,
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.Black
                                )
                            }
                        }
                        Surface(
                            shape = RoundedCornerShape(10.dp),
                            color = if (!isGame) colors.emerald.copy(alpha = 0.2f) else colors.subCardFill,
                            border = BorderStroke(1.dp, if (!isGame) colors.emerald else colors.subCardBorder),
                            modifier = Modifier
                                .weight(1f)
                                .defaultMinSize(minHeight = 40.dp)
                                .clip(RoundedCornerShape(10.dp))
                                .clickable {
                                    prizeCategory = "NEW_USER_WELCOME"
                                    if (profile.isBlank() || profile == "2M" || profile.contains("1 جيجا")) {
                                        profile = "هدية ترحيب مستخدم جديد · نيترو"
                                    }
                                }
                        ) {
                            Box(contentAlignment = Alignment.Center, modifier = Modifier.padding(horizontal = 6.dp, vertical = 8.dp)) {
                                Text(
                                    text = "جوائز المستخدمين الجدد",
                                    color = if (!isGame) colors.emerald else colors.textSecondary,
                                    fontSize = 10.5.sp,
                                    fontWeight = FontWeight.Black
                                )
                            }
                        }
                    }
                    Text(
                        text = if (prizeCategory == "NEW_USER_WELCOME") {
                            "تُرسل تلقائياً عبر رسالة الدعم لكل مستخدم جديد عند تسجيل حسابه."
                        } else {
                            "تُصرف حصرياً للفائزين في لعبة بطائق نيترو ولا تتداخل مع هدايا الجدد."
                        },
                        color = colors.textMuted,
                        fontSize = 10.5.sp
                    )
                    OutlinedTextField(
                        value = code,
                        onValueChange = { code = it },
                        label = { Text("رقم الكرت (مثال: WIN884120)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = profile,
                        onValueChange = { profile = it },
                        label = { Text("الباقة / الفئة") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = notes,
                        onValueChange = { notes = it },
                        label = { Text("ملاحظات (اختياري)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                }
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        if (code.isNotBlank()) {
                            viewModel.addPrizeVoucher(code, profile, notes, prizeCategory)
                            showAddPrizeDialog = false
                        }
                    }
                ) {
                    Text("تشفير وحفظ", fontWeight = FontWeight.Black)
                }
            },
            dismissButton = {
                TextButton(onClick = { showAddPrizeDialog = false }) { Text("إلغاء") }
            }
        )
    }

    // Export Encrypted .nitrobak Dialog
    if (showExportBakDialog) {
        var backupPassword by remember { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { showExportBakDialog = false },
            title = { Text("تصدير نسخة مشفرة (.nitrobak)", fontWeight = FontWeight.Black) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(
                        text = "أدخل كلمة مرور قوية لتشفير النسخة الاحتياطية بخوارزمية PBKDF2 + AES-GCM:",
                        fontSize = 12.sp
                    )
                    OutlinedTextField(
                        value = backupPassword,
                        onValueChange = { backupPassword = it },
                        label = { Text("كلمة مرور التشفير") },
                        visualTransformation = PasswordVisualTransformation(),
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                }
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        if (backupPassword.length >= 6) {
                            viewModel.exportNitroBak(backupPassword)
                            showExportBakDialog = false
                        }
                    }
                ) {
                    Text("إنشاء .nitrobak", fontWeight = FontWeight.Black)
                }
            },
            dismissButton = {
                TextButton(onClick = { showExportBakDialog = false }) { Text("إلغاء") }
            }
        )
    }

    // Show Exported .nitrobak Result Dialog
    if (!state.exportedNitroBak.isNullOrBlank()) {
        AlertDialog(
            onDismissRequest = viewModel::clearExportedBlobs,
            title = { Text("تم إنشاء النسخة المشفرة .nitrobak", fontWeight = FontWeight.Black) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("احفظ هذا الملف النصي المشفر في مكان آمن:", fontSize = 12.sp)
                    Surface(
                        shape = RoundedCornerShape(10.dp),
                        color = colors.subCardFill,
                        border = BorderStroke(1.dp, colors.subCardBorder)
                    ) {
                        Text(
                            text = state.exportedNitroBak.orEmpty().take(700) + "...",
                            fontSize = 10.sp,
                            fontFamily = FontFamily.Monospace,
                            maxLines = 7,
                            modifier = Modifier.padding(10.dp)
                        )
                    }
                }
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        clipboard.setText(AnnotatedString(state.exportedNitroBak.orEmpty()))
                        viewModel.clearExportedBlobs()
                    }
                ) {
                    Text("نسخ النسخة المشفرة", fontWeight = FontWeight.Black)
                }
            },
            dismissButton = {
                TextButton(onClick = viewModel::clearExportedBlobs) { Text("إغلاق") }
            }
        )
    }

    // Restore Encrypted .nitrobak Dialog
    if (showRestoreBakDialog) {
        var encryptedBlob by remember { mutableStateOf("") }
        var restorePassword by remember { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { showRestoreBakDialog = false },
            title = { Text("استعادة نسخة مشفرة (.nitrobak)", fontWeight = FontWeight.Black) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(
                        value = encryptedBlob,
                        onValueChange = { encryptedBlob = it },
                        label = { Text("محتوى ملف .nitrobak") },
                        minLines = 3,
                        maxLines = 6,
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = restorePassword,
                        onValueChange = { restorePassword = it },
                        label = { Text("كلمة مرور فك التشفير") },
                        visualTransformation = PasswordVisualTransformation(),
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                }
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        if (encryptedBlob.isNotBlank() && restorePassword.isNotBlank()) {
                            viewModel.restoreNitroBak(encryptedBlob, restorePassword)
                            showRestoreBakDialog = false
                        }
                    }
                ) {
                    Text("فك التشفير والاستعادة", fontWeight = FontWeight.Black)
                }
            },
            dismissButton = {
                TextButton(onClick = { showRestoreBakDialog = false }) { Text("إلغاء") }
            }
        )
    }

    // Guarded Reset Master Database Dialog
    if (showResetDbDialog) {
        var mtPassword by remember { mutableStateOf("") }
        var typedPhrase by remember { mutableStateOf("") }
        var acknowledged by remember { mutableStateOf(false) }
        AlertDialog(
            onDismissRequest = { showResetDbDialog = false },
            title = {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    Icon(Icons.Rounded.WarningAmber, contentDescription = null, tint = colors.danger)
                    Text("تصفير قاعدة البيانات الرئيسية", fontWeight = FontWeight.Black, color = colors.danger)
                }
            },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(
                        text = "سيؤدي هذا الإجراء إلى مسح سجلات قاعدة البيانات المحلية على هاتف المدير MT ورفع resetEpoch لمنع رجوع البيانات القديمة.",
                        fontSize = 11.5.sp
                    )
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Checkbox(
                            checked = acknowledged,
                            onCheckedChange = { acknowledged = it },
                            colors = CheckboxDefaults.colors(checkedColor = colors.danger)
                        )
                        Text("أقر بفهم خطورة حذف البيانات المحلية بالكامل", fontSize = 11.5.sp)
                    }
                    OutlinedTextField(
                        value = mtPassword,
                        onValueChange = { mtPassword = it },
                        label = { Text("كلمة مرور حساب MT") },
                        visualTransformation = PasswordVisualTransformation(),
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = typedPhrase,
                        onValueChange = { typedPhrase = it },
                        label = { Text("اكتب: ${HybridSyncMath.RESET_CONFIRMATION_PHRASE}") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                }
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        viewModel.resetMasterDatabase(mtPassword, typedPhrase, acknowledged)
                        showResetDbDialog = false
                    }
                ) {
                    Text("تنفيذ التصفير", color = colors.danger, fontWeight = FontWeight.Black)
                }
            },
            dismissButton = {
                TextButton(onClick = { showResetDbDialog = false }) { Text("إلغاء") }
            }
        )
    }

    // Separate Confirmation for Legacy Cloud Cleanup
    if (showCleanupLegacyConfirmDialog) {
        AlertDialog(
            onDismissRequest = { showCleanupLegacyConfirmDialog = false },
            title = { Text("تأكيد تنظيف السجلات السحابية القديمة", fontWeight = FontWeight.Black) },
            text = {
                Text(
                    text = "تم التحقق من تطابق السجلات المحلية. هل تريد الآن حذف الوثائق القديمة من المجموعات السحابية الموروثة فقط؟",
                    fontSize = 12.sp
                )
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        viewModel.cleanupLegacyCloudAfterVerification()
                        showCleanupLegacyConfirmDialog = false
                    }
                ) {
                    Text("نعم، تنظيف السجلات القديمة", color = colors.danger, fontWeight = FontWeight.Black)
                }
            },
            dismissButton = {
                TextButton(onClick = { showCleanupLegacyConfirmDialog = false }) { Text("تراجع") }
            }
        )
    }

    if (showAdEditorDialog) {
        AdEditorDialog(
            existingAd = editingAd,
            isBusy = state.isBusy,
            uploadProgress = state.adUploadProgress,
            onDismiss = {
                if (!state.isBusy) {
                    showAdEditorDialog = false
                    editingAd = null
                }
            },
            onSave = { title, adType, textContent, mode, rewardAttempts, maxDailyClaims, showInWheel, showInOverlay, wheelSecs, overlaySecs, priority, isEnabled, mediaUri ->
                viewModel.saveAdCampaign(
                    existingAd = editingAd,
                    title = title,
                    adType = adType,
                    textContent = textContent,
                    requirementMode = mode,
                    rewardAttempts = rewardAttempts,
                    showInWheel = showInWheel,
                    showInOverlay = showInOverlay,
                    wheelDurationSeconds = wheelSecs,
                    overlayDurationSeconds = overlaySecs,
                    maxDailyClaimsPerUser = maxDailyClaims,
                    priorityOrder = priority,
                    isEnabled = isEnabled,
                    mediaUri = mediaUri,
                    onSaved = {
                        showAdEditorDialog = false
                        editingAd = null
                    }
                )
            }
        )
    }

    pendingDeleteAd?.let { adToDelete ->
        AlertDialog(
            onDismissRequest = { pendingDeleteAd = null },
            title = { Text("تأكيد حذف الإعلان نهائياً", color = colors.danger, fontWeight = FontWeight.Black) },
            text = {
                Text(
                    text = "هل أنت متأكد من حذف «${adToDelete.title}» وملف الوسائط المرتبط به من Firebase Storage؟",
                    fontSize = 12.5.sp
                )
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        viewModel.deleteAdCampaign(adToDelete)
                        pendingDeleteAd = null
                    }
                ) {
                    Text("حذف نهائي", color = colors.danger, fontWeight = FontWeight.Black)
                }
            },
            dismissButton = {
                TextButton(onClick = { pendingDeleteAd = null }) { Text("إلغاء") }
            }
        )
    }
}
