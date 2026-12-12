package com.nitro.hotspot.ui.screens.portal

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Block
import androidx.compose.material.icons.rounded.Call
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.CreditCard
import androidx.compose.material.icons.rounded.DataUsage
import androidx.compose.material.icons.rounded.Insights
import androidx.compose.material.icons.rounded.LiveTv
import androidx.compose.material.icons.rounded.LocalCafe
import androidx.compose.material.icons.rounded.Logout
import androidx.compose.material.icons.rounded.Schedule
import androidx.compose.material.icons.rounded.Sms
import androidx.compose.material.icons.rounded.Timer
import androidx.compose.material.icons.rounded.VerifiedUser
import androidx.compose.material.icons.rounded.Wallet
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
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
import androidx.compose.ui.window.Dialog
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.nitro.hotspot.data.model.HapticStyle
import com.nitro.hotspot.data.model.HotspotScreenMode
import com.nitro.hotspot.data.model.UserProfile
import com.nitro.hotspot.ui.components.BalanceAreaChartCard
import com.nitro.hotspot.ui.components.CyberGlassCard
import com.nitro.hotspot.ui.components.CyberSubCard
import com.nitro.hotspot.ui.components.DataSaverModule
import com.nitro.hotspot.ui.components.GlassDockContainer
import com.nitro.hotspot.ui.components.HeaderStatusBar
import com.nitro.hotspot.ui.components.NitroAmbientBackground
import com.nitro.hotspot.ui.components.NitroInfoBottomSheet
import com.nitro.hotspot.ui.components.QRScannerDialog
import com.nitro.hotspot.ui.components.RealSpeedGaugePanel
import com.nitro.hotspot.ui.components.SpeedPanelDisplayMode
import com.nitro.hotspot.ui.components.SpeedSelectorGrid
import com.nitro.hotspot.ui.components.UtilityActionGrid
import com.nitro.hotspot.ui.components.VoucherCommandDeck
import com.nitro.hotspot.ui.components.WeeklyWinnerHomeBanner
import com.nitro.hotspot.ui.components.WinnerPrizeNoticeCard
import com.nitro.hotspot.ui.theme.LocalNitroColors
import com.nitro.hotspot.utils.AndroidSystemBridge
import com.nitro.hotspot.utils.HotspotLogic
import com.nitro.hotspot.viewmodel.PortalViewModel

@Composable
fun PortalScreen(
    viewModel: PortalViewModel,
    verifiedUser: UserProfile? = null,
    isAuthenticated: Boolean = verifiedUser != null,
    isVerifiedAdmin: Boolean = false,
    onOpenAdminMenu: (() -> Unit)? = null,
    adminMenuContent: (@Composable () -> Unit)? = null,
    onOpenSubscriberMenu: (() -> Unit)? = null,
    subscriberMenuContent: (@Composable () -> Unit)? = null,
    onAccountSignOut: (() -> Unit)? = null,
    onOpenApps: () -> Unit,
    onOpenUsageAnalytics: () -> Unit = {},
    onOpenVoucherVault: () -> Unit = {},
    onOpenAppDataUsage: () -> Unit = {}
) {
    val state by viewModel.uiState.collectAsStateWithLifecycle()
    val context = LocalContext.current
    val colors = LocalNitroColors.current

    val cardValidation = HotspotLogic.validateCardCode(state.cardInput)
    val showCardError = state.cardTouched && !cardValidation.valid
    val showCardSuccess = state.cardInput.isNotEmpty() && cardValidation.valid

    val visibleSpeeds = state.config.speedOptions.filter { it.visible }
    val sessionSpeedObj = visibleSpeeds.firstOrNull { it.value == state.session.speedValue }
        ?: visibleSpeeds.firstOrNull()

    NitroAmbientBackground {
        Column(modifier = Modifier.fillMaxSize()) {
            HeaderStatusBar(
                siteName = state.config.siteName,
                networkBannerTitle = state.config.networkBannerTitle,
                isOnline = state.isOnline,
                themeMode = state.themeMode,
                onToggleTheme = { viewModel.toggleTheme() },
                onOpenApps = if (isAuthenticated && !isVerifiedAdmin) onOpenApps else null,
                onOpenAdminMenu = if (isVerifiedAdmin) onOpenAdminMenu else null,
                adminMenuContent = if (isVerifiedAdmin) adminMenuContent else null,
                onOpenSubscriberMenu = if (isAuthenticated && !isVerifiedAdmin) onOpenSubscriberMenu else null,
                subscriberMenuContent = if (isAuthenticated && !isVerifiedAdmin) subscriberMenuContent else null,
                customerGreetingName = if (!isVerifiedAdmin) {
                    verifiedUser?.fullName?.takeIf { it.isNotBlank() }
                } else {
                    null
                },
                isVoucherLoggedIn = state.screenMode == HotspotScreenMode.STATUS && state.session.loggedIn,
                onVoucherLogout = { viewModel.logout() }
            )

            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .weight(1f),
                contentAlignment = Alignment.TopCenter
            ) {
                Column(
                    modifier = Modifier
                        .widthIn(max = 540.dp)
                        .fillMaxWidth()
                        .verticalScroll(rememberScrollState())
                        .navigationBarsPadding()
                        .padding(horizontal = 14.dp, vertical = 14.dp),
                    verticalArrangement = Arrangement.spacedBy(14.dp)
                ) {
                    if (verifiedUser != null && isVerifiedAdmin) {
                        CyberGlassCard(cornerRadius = 16.dp, contentPadding = 10.dp) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Icon(
                                    imageVector = Icons.Rounded.VerifiedUser,
                                    contentDescription = null,
                                    tint = colors.emerald,
                                    modifier = Modifier.size(18.dp)
                                )
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(
                                        text = verifiedUser.fullName.ifBlank { "حساب إدارة موثّق" },
                                        color = colors.textPrimary,
                                        fontSize = 12.5.sp,
                                        fontWeight = FontWeight.ExtraBold,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                    if (verifiedUser.phone.isNotBlank()) {
                                        Text(
                                            text = verifiedUser.phone,
                                            color = colors.gold,
                                            fontSize = 11.sp,
                                            fontFamily = FontFamily.Monospace
                                        )
                                    }
                                }
                            }
                        }
                    }

                    if (isAuthenticated && !isVerifiedAdmin) {
                        // Smart Modules Quick Launch Strip: Usage Analytics | Voucher Vault | Per-App Wi-Fi Monitor
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            PortalModuleChip(
                                label = "تحليلات الاستهلاك",
                                icon = Icons.Rounded.Insights,
                                accent = colors.cyan,
                                onClick = {
                                    AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                                    onOpenUsageAnalytics()
                                },
                                modifier = Modifier.weight(1f)
                            )
                            PortalModuleChip(
                                label = "خزنة الكروت",
                                icon = Icons.Rounded.Wallet,
                                accent = colors.gold,
                                onClick = {
                                    AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                                    onOpenVoucherVault()
                                },
                                modifier = Modifier.weight(1f)
                            )
                            PortalModuleChip(
                                label = "بيانات التطبيقات",
                                icon = Icons.Rounded.DataUsage,
                                accent = colors.emerald,
                                onClick = {
                                    AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                                    onOpenAppDataUsage()
                                },
                                modifier = Modifier.weight(1f)
                            )
                        }
                    }

                    AnimatedContent(
                        targetState = state.screenMode,
                        transitionSpec = { fadeIn() togetherWith fadeOut() },
                        label = "portal_screen_mode"
                    ) { mode ->
                        when (mode) {
                            HotspotScreenMode.LOGIN -> {
                                Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
                                    VoucherCommandDeck(
                                        cardInput = state.cardInput,
                                        onCardChange = viewModel::onCardInputChange,
                                        cardValidation = cardValidation,
                                        showCardError = showCardError,
                                        showCardSuccess = showCardSuccess,
                                        shakeTrigger = state.shakeTrigger,
                                        isConnecting = state.isConnecting,
                                        savedCards = state.savedCards,
                                        onSelectSavedCard = viewModel::onSelectSavedCard,
                                        onRemoveSavedCard = viewModel::onRemoveSavedCard,
                                        onSubmit = {
                                            viewModel.submitLogin(
                                                onErrorHaptic = {
                                                    AndroidSystemBridge.triggerHaptic(context, HapticStyle.ERROR)
                                                },
                                                onSuccessHaptic = {
                                                    AndroidSystemBridge.triggerHaptic(context, HapticStyle.SUCCESS)
                                                }
                                            )
                                        }
                                    )

                                    SpeedSelectorGrid(
                                        speedOptions = state.config.speedOptions,
                                        selectedSpeedValue = state.selectedSpeedValue,
                                        onSelectSpeed = viewModel::onSelectSpeed
                                    )

                                    DataSaverModule(
                                        enabled = state.blockGoogleUpdates,
                                        onToggle = viewModel::onToggleDataSaver
                                    )

                                    WeeklyWinnerHomeBanner(
                                        showcase = state.weeklyWinnerShowcase
                                    )

                                    if (isAuthenticated && !isVerifiedAdmin) {
                                        val pendingDelivery = state.userWeeklyDeliveries.firstOrNull {
                                            it.acknowledgedAtMillis == null
                                        }
                                        if (pendingDelivery != null) {
                                            WinnerPrizeNoticeCard(
                                                delivery = pendingDelivery,
                                                onUsePrizeCode = viewModel::useWeeklyPrizeCode,
                                                onAcknowledge = viewModel::acknowledgeWeeklyPrizeDelivery
                                            )
                                        }
                                    }

                                    UtilityActionGrid(
                                        whatsappNumber = state.config.whatsappNumber,
                                        phoneNumber = state.config.phoneNumber,
                                        developerName = state.config.developerName,
                                        imageVisible = state.config.imageVisible,
                                        sliderImages = state.config.sliderImages,
                                        sliderHidden = state.sliderHidden,
                                        onToggleSlider = viewModel::onToggleSlider,
                                        onOpenSheet = viewModel::openSheet,
                                        onOpenQrScanner = viewModel::openQrDialog
                                    )
                                }
                            }

                            HotspotScreenMode.STATUS -> {
                                LiveSessionTelemetrySection(
                                    state = state,
                                    sessionPlanName = sessionSpeedObj?.name,
                                    onToggleSessionDataSaver = viewModel::onToggleSessionDataSaver,
                                    onStartOrStopSpeedTest = viewModel::startOrStopSpeedTest,
                                    onVoucherLogout = viewModel::logout,
                                    onOpenApps = if (isAuthenticated && !isVerifiedAdmin) {
                                        {
                                            AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                                            onOpenApps()
                                        }
                                    } else {
                                        null
                                    }
                                )
                            }

                            HotspotScreenMode.BLOCKED -> {
                                GlassDockContainer(cornerRadius = 26.dp, contentPadding = 18.dp) {
                                    CyberGlassCard(
                                        cornerRadius = 18.dp,
                                        borderColor = colors.danger.copy(alpha = 0.50f),
                                        contentPadding = 18.dp
                                    ) {
                                        Column(
                                            modifier = Modifier.fillMaxWidth(),
                                            horizontalAlignment = Alignment.CenterHorizontally,
                                            verticalArrangement = Arrangement.spacedBy(8.dp)
                                        ) {
                                            Icon(
                                                imageVector = Icons.Rounded.Block,
                                                contentDescription = null,
                                                tint = colors.danger,
                                                modifier = Modifier.size(38.dp)
                                            )
                                            Text(
                                                text = "أنت محظور",
                                                color = colors.danger,
                                                fontSize = 20.sp,
                                                fontWeight = FontWeight.Black
                                            )
                                            Text(
                                                text = "تم حظرك بسبب تجاوز الحد المسموح من المحاولات الخاطئة",
                                                color = colors.textMuted,
                                                fontSize = 12.sp,
                                                textAlign = TextAlign.Center
                                            )
                                        }
                                    }

                                    Spacer(modifier = Modifier.height(14.dp))

                                    CyberGlassCard(cornerRadius = 18.dp, contentPadding = 18.dp) {
                                        Column(
                                            modifier = Modifier.fillMaxWidth(),
                                            horizontalAlignment = Alignment.CenterHorizontally,
                                            verticalArrangement = Arrangement.spacedBy(12.dp)
                                        ) {
                                            Text(
                                                text = "بقي على فك الحظر",
                                                color = colors.textPrimary,
                                                fontSize = 14.sp,
                                                fontWeight = FontWeight.Bold
                                            )
                                            Text(
                                                text = HotspotLogic.formatCountdown(state.blockRemainingMs),
                                                color = colors.danger,
                                                fontSize = 20.sp,
                                                fontWeight = FontWeight.Black,
                                                fontFamily = FontFamily.Monospace
                                            )
                                            Surface(
                                                shape = RoundedCornerShape(14.dp),
                                                color = colors.cyan.copy(alpha = 0.16f),
                                                border = BorderStroke(1.dp, colors.cyan.copy(alpha = 0.45f)),
                                                modifier = Modifier
                                                    .defaultMinSize(minHeight = 48.dp)
                                                    .clip(RoundedCornerShape(14.dp))
                                                    .clickable {
                                                        AndroidSystemBridge.openDialer(context, state.config.phoneNumber)
                                                    }
                                            ) {
                                                Row(
                                                    modifier = Modifier.padding(horizontal = 18.dp, vertical = 12.dp),
                                                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                                                    verticalAlignment = Alignment.CenterVertically
                                                ) {
                                                    Icon(
                                                        imageVector = Icons.Rounded.Call,
                                                        contentDescription = null,
                                                        tint = colors.cyan,
                                                        modifier = Modifier.size(16.dp)
                                                    )
                                                    Text(
                                                        text = "اتصل بنا (${state.config.phoneNumber})",
                                                        color = colors.cyan,
                                                        fontSize = 12.sp,
                                                        fontWeight = FontWeight.Bold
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

        // System Alert / Error Popup Dialog
        if (state.popup.open) {
            Dialog(onDismissRequest = viewModel::dismissPopup) {
                GlassDockContainer(cornerRadius = 24.dp, contentPadding = 18.dp) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.End
                    ) {
                        CyberSubCard(
                            cornerRadius = 12.dp,
                            modifier = Modifier
                                .size(44.dp)
                                .clip(RoundedCornerShape(12.dp))
                                .clickable(onClick = viewModel::dismissPopup)
                        ) {
                            Box(
                                modifier = Modifier.matchParentSize(),
                                contentAlignment = Alignment.Center
                            ) {
                                Icon(
                                    imageVector = Icons.Rounded.Close,
                                    contentDescription = "إغلاق التنبيه",
                                    tint = colors.cyan
                                )
                            }
                        }
                    }
                    Spacer(modifier = Modifier.height(6.dp))
                    Text(
                        text = state.popup.message,
                        color = colors.textPrimary,
                        fontSize = 15.sp,
                        fontWeight = FontWeight.Bold,
                        textAlign = TextAlign.Center,
                        lineHeight = 22.sp,
                        modifier = Modifier.fillMaxWidth()
                    )
                    if (state.popup.isError) {
                        Spacer(modifier = Modifier.height(14.dp))
                        Surface(
                            shape = RoundedCornerShape(14.dp),
                            color = colors.cyan.copy(alpha = 0.20f),
                            border = BorderStroke(1.dp, colors.cyan.copy(alpha = 0.55f)),
                            modifier = Modifier
                                .fillMaxWidth()
                                .defaultMinSize(minHeight = 48.dp)
                                .clip(RoundedCornerShape(14.dp))
                                .clickable {
                                    val voucher = state.cardInput.ifBlank { state.session.username }
                                    AndroidSystemBridge.openSmsErrorReport(
                                        context = context,
                                        smsNumber = state.config.smsErrorNumber,
                                        messageBody = "${state.popup.message} ----- رقم الكرت $voucher"
                                    )
                                }
                        ) {
                            Row(
                                modifier = Modifier.padding(vertical = 12.dp),
                                horizontalArrangement = Arrangement.Center,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Icon(
                                    imageVector = Icons.Rounded.Sms,
                                    contentDescription = null,
                                    tint = colors.cyan,
                                    modifier = Modifier.size(16.dp)
                                )
                                Spacer(modifier = Modifier.width(6.dp))
                                Text(
                                    text = "إرسال الخطأ للدعم",
                                    color = colors.textPrimary,
                                    fontSize = 13.sp,
                                    fontWeight = FontWeight.ExtraBold
                                )
                            }
                        }
                    }
                }
            }
        }

        QRScannerDialog(
            open = state.qrDialogOpen,
            onDismiss = viewModel::closeQrDialog,
            onVoucherDetected = viewModel::onQrVoucherDetected
        )

        NitroInfoBottomSheet(
            activeSheet = state.activeSheet,
            config = state.config,
            onDismiss = viewModel::closeSheet
        )
    }
}

@Composable
private fun PortalModuleChip(
    label: String,
    icon: ImageVector,
    accent: Color,
    onClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    val colors = LocalNitroColors.current
    Surface(
        shape = RoundedCornerShape(15.dp),
        color = colors.cyberCardFill,
        border = BorderStroke(1.dp, accent.copy(alpha = 0.42f)),
        modifier = modifier
            .defaultMinSize(minHeight = 62.dp)
            .clip(RoundedCornerShape(15.dp))
            .clickable(onClick = onClick)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 6.dp, vertical = 9.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(4.dp)
        ) {
            Icon(
                imageVector = icon,
                contentDescription = null,
                tint = accent,
                modifier = Modifier.size(19.dp)
            )
            Text(
                text = label,
                color = colors.textPrimary,
                fontSize = 10.5.sp,
                fontWeight = FontWeight.ExtraBold,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                textAlign = TextAlign.Center
            )
        }
    }
}

@Composable
private fun LiveSessionTelemetrySection(
    state: PortalUiState,
    sessionPlanName: String?,
    onToggleSessionDataSaver: () -> Unit,
    onStartOrStopSpeedTest: () -> Unit,
    onVoucherLogout: () -> Unit,
    onOpenApps: (() -> Unit)? = null
) {
    val context = LocalContext.current
    val colors = LocalNitroColors.current
    val session = state.session

    GlassDockContainer(cornerRadius = 26.dp, contentPadding = 14.dp) {
        // 1. Active MikroTik Voucher Number Banner at top of Status Page
        CyberGlassCard(cornerRadius = 18.dp, contentPadding = 12.dp) {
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
                        border = BorderStroke(1.dp, colors.cyan.copy(alpha = 0.40f)),
                        modifier = Modifier.size(38.dp)
                    ) {
                        Box(contentAlignment = Alignment.Center) {
                            Icon(
                                imageVector = Icons.Rounded.CreditCard,
                                contentDescription = null,
                                tint = colors.cyan,
                                modifier = Modifier.size(20.dp)
                            )
                        }
                    }
                    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text(
                            text = buildString {
                                append("رقم الكرت المستخدم")
                                if (!sessionPlanName.isNullOrBlank()) {
                                    append(" · ")
                                    append(sessionPlanName)
                                }
                            },
                            color = colors.textMuted,
                            fontSize = 10.5.sp,
                            fontWeight = FontWeight.Bold,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                        CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                            Text(
                                text = session.username.ifBlank { "—" },
                                color = colors.cyan,
                                fontSize = 16.sp,
                                fontWeight = FontWeight.Black,
                                fontFamily = FontFamily.Monospace,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                    }
                }

                Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(3.dp)) {
                    Surface(
                        shape = RoundedCornerShape(999.dp),
                        color = colors.emerald.copy(alpha = 0.16f),
                        border = BorderStroke(1.dp, colors.emerald.copy(alpha = 0.40f))
                    ) {
                        Text(
                            text = "متصل",
                            color = colors.emerald,
                            fontSize = 10.sp,
                            fontWeight = FontWeight.ExtraBold,
                            modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp)
                        )
                    }
                    CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                        Text(
                            text = session.ip.ifBlank { "—" },
                            color = colors.textMuted,
                            fontSize = 10.sp,
                            fontFamily = FontFamily.Monospace
                        )
                    }
                }
            }
        }

        Spacer(modifier = Modifier.height(10.dp))

        // 2. Side-by-side Graphic Regions: Balance & Consumption Chart + Live Connection Speed Gauge
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.Top
        ) {
            BalanceAreaChartCard(
                bytesIn = session.bytesIn,
                bytesOut = session.bytesOut,
                remainBytesTotal = session.remainBytesTotal,
                balanceSeries = state.balanceSeries,
                compact = true,
                modifier = Modifier.weight(1f)
            )
            RealSpeedGaugePanel(
                state = state.speedTest,
                planName = sessionPlanName,
                onStartOrStop = onStartOrStopSpeedTest,
                displayMode = SpeedPanelDisplayMode.GAUGE_ONLY,
                modifier = Modifier.weight(1f)
            )
        }

        Spacer(modifier = Modifier.height(10.dp))

        // 3. Adjacent Cards Below: Remaining Time + Uptime
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            CyberGlassCard(
                modifier = Modifier.weight(1f),
                cornerRadius = 16.dp,
                contentPadding = 12.dp
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(5.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.Schedule,
                            contentDescription = null,
                            tint = colors.gold,
                            modifier = Modifier.size(15.dp)
                        )
                        Text(
                            text = "الوقت المتبقي",
                            color = colors.textMuted,
                            fontSize = 11.sp
                        )
                    }
                    Text(
                        text = HotspotLogic.toArabicTime(session.sessionTimeLeft).ifBlank { "مفتوح" },
                        color = colors.textPrimary,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Bold,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
            }

            CyberGlassCard(
                modifier = Modifier.weight(1f),
                cornerRadius = 16.dp,
                contentPadding = 12.dp
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(5.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.Timer,
                            contentDescription = null,
                            tint = colors.cyan,
                            modifier = Modifier.size(15.dp)
                        )
                        Text(
                            text = "وقت الاتصال",
                            color = colors.textMuted,
                            fontSize = 11.sp
                        )
                    }
                    Text(
                        text = HotspotLogic.toArabicTime(session.uptime),
                        color = colors.textPrimary,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Bold,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
            }
        }

        Spacer(modifier = Modifier.height(10.dp))

        // 4. Session Google Updates Data Saver Switch + Optional Entertainment/Broadcast Tiles
        CyberGlassCard(cornerRadius = 18.dp, contentPadding = 12.dp) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(
                        text = "تحديثات جوجل (حماية الرصيد)",
                        color = colors.textMuted,
                        fontSize = 11.5.sp
                    )
                    Text(
                        text = if (session.blockGoogleUpdates) "تم إيقافها" else "غير مُفعل",
                        color = if (session.blockGoogleUpdates) colors.cyan else colors.textSecondary,
                        fontSize = 13.5.sp,
                        fontWeight = FontWeight.ExtraBold
                    )
                }
                Switch(
                    checked = session.blockGoogleUpdates,
                    onCheckedChange = {
                        AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                        onToggleSessionDataSaver()
                    },
                    colors = SwitchDefaults.colors(
                        checkedThumbColor = Color.White,
                        checkedTrackColor = colors.cyan,
                        uncheckedThumbColor = Color.White,
                        uncheckedTrackColor = colors.trackBg
                    )
                )
            }
        }

        val showAppsTile = state.config.entertainmentUrl.isNotBlank() && onOpenApps != null
        val showLiveTile = state.config.liveBroadcastUrl.isNotBlank()
        if (showAppsTile || showLiveTile) {
            Spacer(modifier = Modifier.height(10.dp))
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                if (showAppsTile && onOpenApps != null) {
                    SessionActionTile(
                        label = "الاستراحة",
                        icon = Icons.Rounded.LocalCafe,
                        accent = colors.cyan,
                        onClick = onOpenApps,
                        modifier = Modifier.weight(1f)
                    )
                }
                if (showLiveTile) {
                    SessionActionTile(
                        label = "بث مباشر",
                        icon = Icons.Rounded.LiveTv,
                        accent = colors.emerald,
                        onClick = {
                            AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                            AndroidSystemBridge.openExternalUrl(context, state.config.liveBroadcastUrl)
                        },
                        modifier = Modifier.weight(1f)
                    )
                }
            }
        }

        Spacer(modifier = Modifier.height(10.dp))

        // 5. Speed Test Execution Controls & Results Directly Above Voucher Logout
        RealSpeedGaugePanel(
            state = state.speedTest,
            planName = sessionPlanName,
            onStartOrStop = onStartOrStopSpeedTest,
            displayMode = SpeedPanelDisplayMode.CONTROLS_ONLY
        )

        Spacer(modifier = Modifier.height(12.dp))

        // 6. MikroTik Voucher Logout Button at Bottom of Status Page
        Surface(
            shape = RoundedCornerShape(16.dp),
            color = colors.danger.copy(alpha = 0.16f),
            border = BorderStroke(1.2.dp, colors.danger.copy(alpha = 0.55f)),
            modifier = Modifier
                .fillMaxWidth()
                .defaultMinSize(minHeight = 50.dp)
                .clip(RoundedCornerShape(16.dp))
                .clickable {
                    AndroidSystemBridge.triggerHaptic(context, HapticStyle.MEDIUM)
                    onVoucherLogout()
                }
        ) {
            Row(
                modifier = Modifier.padding(vertical = 13.dp),
                horizontalArrangement = Arrangement.Center,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Icon(
                    imageVector = Icons.Rounded.Logout,
                    contentDescription = null,
                    tint = colors.danger,
                    modifier = Modifier.size(18.dp)
                )
                Spacer(modifier = Modifier.width(8.dp))
                Text(
                    text = "خروج من الكرت",
                    color = colors.danger,
                    fontSize = 14.sp,
                    fontWeight = FontWeight.Black
                )
            }
        }
    }
}

@Composable
private fun SessionActionTile(
    label: String,
    icon: ImageVector,
    accent: Color,
    onClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    val colors = LocalNitroColors.current
    Surface(
        shape = RoundedCornerShape(18.dp),
        color = colors.subCardFill,
        border = BorderStroke(1.1.dp, accent.copy(alpha = 0.36f)),
        modifier = modifier
            .defaultMinSize(minHeight = 90.dp)
            .clip(RoundedCornerShape(18.dp))
            .clickable(onClick = onClick)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 4.dp, vertical = 10.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Surface(
                shape = RoundedCornerShape(14.dp),
                color = accent.copy(alpha = 0.16f),
                border = BorderStroke(1.dp, accent.copy(alpha = 0.45f)),
                modifier = Modifier.size(44.dp)
            ) {
                Box(
                    modifier = Modifier.background(
                        Brush.verticalGradient(
                            colors = listOf(accent.copy(alpha = 0.20f), Color.Transparent)
                        )
                    ),
                    contentAlignment = Alignment.Center
                ) {
                    Icon(
                        imageVector = icon,
                        contentDescription = null,
                        tint = accent,
                        modifier = Modifier.size(21.dp)
                    )
                }
            }
            Text(
                text = label,
                color = colors.textPrimary,
                fontSize = 10.5.sp,
                fontWeight = FontWeight.ExtraBold,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
    }
}
