package com.nitro.hotspot.navigation

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.AdminPanelSettings
import androidx.compose.material.icons.rounded.Casino
import androidx.compose.material.icons.rounded.ChevronLeft
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Dashboard
import androidx.compose.material.icons.rounded.DataUsage
import androidx.compose.material.icons.rounded.Forum
import androidx.compose.material.icons.rounded.Home
import androidx.compose.material.icons.rounded.Info
import androidx.compose.material.icons.rounded.LiveTv
import androidx.compose.material.icons.rounded.Login
import androidx.compose.material.icons.rounded.Logout
import androidx.compose.material.icons.rounded.NotificationsActive
import androidx.compose.material.icons.rounded.Person
import androidx.compose.material.icons.rounded.Smartphone
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavHostController
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import com.nitro.hotspot.data.model.AdCampaign
import com.nitro.hotspot.data.model.AdPlacement
import com.nitro.hotspot.data.model.AuthSessionState
import com.nitro.hotspot.data.model.HapticStyle
import com.nitro.hotspot.di.AppContainer
import com.nitro.hotspot.ui.components.DynamicAdPlayer
import com.nitro.hotspot.ui.components.NitroAmbientBackground
import com.nitro.hotspot.ui.components.NitroCyberEmblem
import com.nitro.hotspot.ui.components.NitroOnboardingGuideDialog
import com.nitro.hotspot.ui.screens.admin.AdminDashboardScreen
import com.nitro.hotspot.ui.screens.admin.adminControlSectionIcon
import com.nitro.hotspot.ui.screens.analytics.UsageAnalyticsScreen
import com.nitro.hotspot.ui.screens.apps.AppsScreen
import com.nitro.hotspot.ui.screens.appusage.AppDataUsageScreen
import com.nitro.hotspot.ui.screens.auth.EmailVerificationScreen
import com.nitro.hotspot.ui.screens.auth.ForgotPasswordScreen
import com.nitro.hotspot.ui.screens.auth.LoginScreen
import com.nitro.hotspot.ui.screens.auth.RegisterScreen
import com.nitro.hotspot.ui.screens.chat.SupportChatScreen
import com.nitro.hotspot.ui.screens.games.LuckGamesScreen
import com.nitro.hotspot.ui.screens.portal.PortalScreen
import com.nitro.hotspot.ui.screens.profile.ProfileScreen
import com.nitro.hotspot.ui.screens.vault.VoucherVaultScreen
import com.nitro.hotspot.ui.theme.LocalNitroColors
import com.nitro.hotspot.ui.theme.NitroPalette
import com.nitro.hotspot.utils.AdSystemMath
import com.nitro.hotspot.utils.AdminControlHubMath
import com.nitro.hotspot.utils.AdminScreenNotification
import com.nitro.hotspot.utils.AdminSectionAlertsMath
import com.nitro.hotspot.utils.AndroidSystemBridge
import java.util.UUID
import kotlinx.coroutines.delay
import com.nitro.hotspot.viewmodel.AdminDashboardTab
import com.nitro.hotspot.viewmodel.AdminViewModel
import com.nitro.hotspot.viewmodel.AppDataUsageViewModel
import com.nitro.hotspot.viewmodel.AppsViewModel
import com.nitro.hotspot.viewmodel.AuthViewModel
import com.nitro.hotspot.viewmodel.LuckGameViewModel
import com.nitro.hotspot.viewmodel.PortalViewModel
import com.nitro.hotspot.viewmodel.SupportChatViewModel
import com.nitro.hotspot.viewmodel.UsageAnalyticsViewModel
import com.nitro.hotspot.viewmodel.VoucherVaultViewModel

private data class NitroBottomTab(
    val route: String,
    val label: String,
    val icon: ImageVector
)

private val bottomNavTabs = listOf(
    NitroBottomTab(route = NitroRoutes.PORTAL, label = "الرئيسية", icon = Icons.Rounded.Home),
    NitroBottomTab(route = NitroRoutes.APP_DATA_USAGE, label = "التطبيقات", icon = Icons.Rounded.DataUsage),
    NitroBottomTab(route = NitroRoutes.LUCK_GAMES, label = "بطائق نيترو", icon = Icons.Rounded.Casino),
    NitroBottomTab(route = NitroRoutes.SUPPORT_CHAT, label = "الدعم", icon = Icons.Rounded.Forum),
    NitroBottomTab(route = NitroRoutes.PROFILE, label = "حسابي", icon = Icons.Rounded.Person)
)

private val topLevelBottomRoutes = bottomNavTabs.map { it.route }.toSet()

@Composable
fun AppNavGraph(
    container: AppContainer,
    navController: NavHostController = rememberNavController(),
    deepLinkRoute: String? = null,
    deepLinkAppPackage: String? = null,
    onConsumeDeepLink: () -> Unit = {}
) {
    val authViewModel: AuthViewModel = viewModel(
        factory = AuthViewModel.provideFactory(container)
    )
    val portalViewModel: PortalViewModel = viewModel(
        factory = PortalViewModel.provideFactory(container)
    )
    val adminViewModel: AdminViewModel = viewModel(
        factory = AdminViewModel.provideFactory(container)
    )
    val authState by authViewModel.uiState.collectAsStateWithLifecycle()
    val adminState by adminViewModel.uiState.collectAsStateWithLifecycle()
    val backStackEntry by navController.currentBackStackEntryAsState()
    val currentRoute = backStackEntry?.destination?.route
    val context = LocalContext.current
    val colors = LocalNitroColors.current
    var showAdminMenu by remember { mutableStateOf(false) }
    var showSubscriberMenu by remember { mutableStateOf(false) }
    var showManualOnboardingGuide by remember { mutableStateOf(false) }

    LaunchedEffect(authState.sessionState, authState.isVerifiedAdmin, currentRoute, deepLinkRoute) {
        when (authState.sessionState) {
            AuthSessionState.LOADING -> Unit
            AuthSessionState.UNAUTHENTICATED -> {
                showAdminMenu = false
                showSubscriberMenu = false
                val allowedRoutes = setOf(
                    NitroRoutes.PORTAL,
                    NitroRoutes.AUTH_LOGIN,
                    NitroRoutes.AUTH_REGISTER,
                    NitroRoutes.AUTH_FORGOT_PASSWORD
                )
                if (currentRoute !in allowedRoutes) {
                    navController.navigate(NitroRoutes.PORTAL) {
                        popUpTo(0) { inclusive = true }
                        launchSingleTop = true
                    }
                }
            }
            AuthSessionState.UNVERIFIED -> {
                showAdminMenu = false
                showSubscriberMenu = false
                val allowedRoutes = setOf(
                    NitroRoutes.PORTAL,
                    NitroRoutes.AUTH_VERIFY_EMAIL
                )
                if (currentRoute !in allowedRoutes) {
                    navController.navigate(NitroRoutes.PORTAL) {
                        popUpTo(0) { inclusive = true }
                        launchSingleTop = true
                    }
                }
            }
            AuthSessionState.VERIFIED -> {
                val authRoutes = setOf(
                    NitroRoutes.AUTH_LOADING,
                    NitroRoutes.AUTH_LOGIN,
                    NitroRoutes.AUTH_REGISTER,
                    NitroRoutes.AUTH_VERIFY_EMAIL,
                    NitroRoutes.AUTH_FORGOT_PASSWORD
                )
                val subscriberOnlyRoutes = setOf(
                    NitroRoutes.APP_DATA_USAGE,
                    NitroRoutes.LUCK_GAMES,
                    NitroRoutes.SUPPORT_CHAT,
                    NitroRoutes.USAGE_ANALYTICS,
                    NitroRoutes.VOUCHER_VAULT,
                    NitroRoutes.APPS
                )
                if (!authState.isVerifiedAdmin && currentRoute == NitroRoutes.ADMIN_DASHBOARD) {
                    navController.navigate(NitroRoutes.PORTAL) {
                        popUpTo(NitroRoutes.PORTAL) { inclusive = false }
                        launchSingleTop = true
                    }
                } else if (authState.isVerifiedAdmin && currentRoute in subscriberOnlyRoutes) {
                    navController.navigate(NitroRoutes.PORTAL) {
                        popUpTo(NitroRoutes.PORTAL) { inclusive = false }
                        launchSingleTop = true
                    }
                } else if (!authState.isVerifiedAdmin && deepLinkRoute == NitroRoutes.APP_DATA_USAGE && currentRoute != NitroRoutes.APP_DATA_USAGE) {
                    navController.navigate(NitroRoutes.APP_DATA_USAGE) {
                        popUpTo(NitroRoutes.PORTAL) { saveState = true }
                        launchSingleTop = true
                    }
                } else if (currentRoute == null || currentRoute in authRoutes) {
                    navController.navigate(NitroRoutes.PORTAL) {
                        popUpTo(0) { inclusive = true }
                        launchSingleTop = true
                    }
                }
            }
        }
    }

    val isVerified = authState.sessionState == AuthSessionState.VERIFIED
    val adminBottomRoutes = setOf(
        NitroRoutes.PORTAL,
        NitroRoutes.ADMIN_DASHBOARD,
        NitroRoutes.PROFILE
    )
    val showAdminBottomBar = isVerified && authState.isVerifiedAdmin && currentRoute in adminBottomRoutes
    val showSubscriberBottomBar = isVerified && !authState.isVerifiedAdmin && currentRoute in topLevelBottomRoutes
    val guestBottomRoutes = setOf(NitroRoutes.PORTAL)
    val showGuestLoginBar = (authState.sessionState == AuthSessionState.UNAUTHENTICATED ||
        authState.sessionState == AuthSessionState.UNVERIFIED) &&
        currentRoute in guestBottomRoutes

    val unreadAdminSupportCount = if (authState.isVerifiedAdmin) {
        adminState.chatThreads.sumOf { it.unreadByAdmin.toInt() }
    } else {
        0
    }

    val navigateToAdminHub: () -> Unit = {
        adminViewModel.openControlHub()
        if (currentRoute != NitroRoutes.ADMIN_DASHBOARD) {
            navController.navigate(NitroRoutes.ADMIN_DASHBOARD) {
                popUpTo(NitroRoutes.PORTAL) { saveState = true }
                launchSingleTop = true
                restoreState = true
            }
        }
    }

    val adminMenuComposable: @Composable () -> Unit = {
        NitroAdminDropdownMenu(
            expanded = showAdminMenu,
            onDismiss = { showAdminMenu = false },
            adminEmail = authState.verifiedAccountEmail.ifBlank {
                authState.currentUserProfile?.email.orEmpty().ifBlank { "strangerperson621@gmail.com" }
            },
            currentRoute = currentRoute,
            onOpenProfile = {
                showAdminMenu = false
                if (currentRoute != NitroRoutes.PROFILE) {
                    navController.navigate(NitroRoutes.PROFILE) {
                        popUpTo(NitroRoutes.PORTAL) { saveState = true }
                        launchSingleTop = true
                        restoreState = true
                    }
                }
            },
            onOpenGuide = {
                showAdminMenu = false
                showManualOnboardingGuide = true
            },
            onSignOut = {
                showAdminMenu = false
                authViewModel.signOut()
            }
        )
    }

    val subscriberMenuComposable: @Composable () -> Unit = {
        NitroSubscriberDropdownMenu(
            expanded = showSubscriberMenu,
            onDismiss = { showSubscriberMenu = false },
            onOpenGuide = {
                showSubscriberMenu = false
                showManualOnboardingGuide = true
            },
            onOpenApps = {
                showSubscriberMenu = false
                navController.navigate(NitroRoutes.APPS)
            },
            onOpenUsageAnalytics = {
                showSubscriberMenu = false
                navController.navigate(NitroRoutes.USAGE_ANALYTICS)
            }
        )
    }

    // App-wide Eligible Ads & Floating Overlay Rotation Scheduler (strictly disabled for verified Admin)
    var eligibleAds by remember { mutableStateOf<List<AdCampaign>>(emptyList()) }
    var todayAdClaimCounts by remember { mutableStateOf<Map<String, Int>>(emptyMap()) }
    var activeOverlayAd by remember { mutableStateOf<AdCampaign?>(null) }
    var overlaySessionId by remember { mutableStateOf("") }
    var overlayRotationIdx by remember { mutableIntStateOf(0) }
    var lastOverlayShownAtMillis by remember { mutableStateOf(0L) }
    var overlayRewardToast by remember { mutableStateOf<String?>(null) }

    val currentUid = authState.currentUserProfile?.uid.orEmpty()

    LaunchedEffect(isVerified, authState.isVerifiedAdmin) {
        if (!isVerified || authState.isVerifiedAdmin) {
            eligibleAds = emptyList()
            activeOverlayAd = null
            return@LaunchedEffect
        }
        container.adRepository.observeClientEligibleAds().collect { list ->
            eligibleAds = list
        }
    }

    LaunchedEffect(isVerified, authState.isVerifiedAdmin, currentUid) {
        if (!isVerified || authState.isVerifiedAdmin || currentUid.isBlank()) {
            todayAdClaimCounts = emptyMap()
            return@LaunchedEffect
        }
        container.adRepository.observeUserDailyAdCaps(currentUid).collect { caps ->
            todayAdClaimCounts = caps
        }
    }

    val overlayAllowedOnRoute = isVerified &&
        !authState.isVerifiedAdmin &&
        currentRoute != null &&
        currentRoute !in setOf(
            NitroRoutes.ADMIN_DASHBOARD,
            NitroRoutes.PROFILE,
            NitroRoutes.LUCK_GAMES,
            NitroRoutes.AUTH_LOADING,
            NitroRoutes.AUTH_LOGIN,
            NitroRoutes.AUTH_REGISTER,
            NitroRoutes.AUTH_VERIFY_EMAIL,
            NitroRoutes.AUTH_FORGOT_PASSWORD
        )

    LaunchedEffect(overlayAllowedOnRoute, eligibleAds, todayAdClaimCounts) {
        if (!overlayAllowedOnRoute) {
            activeOverlayAd = null
            return@LaunchedEffect
        }
        val overlayPool = AdSystemMath.getEligibleAdsForPlacement(
            eligibleAds,
            AdPlacement.OVERLAY,
            todayAdClaimCounts
        )
        if (activeOverlayAd != null && overlayPool.none { it.id == activeOverlayAd?.id }) {
            activeOverlayAd = null
        }
        if (overlayPool.isEmpty() || activeOverlayAd != null) return@LaunchedEffect
        if (System.currentTimeMillis() - lastOverlayShownAtMillis < 30_000L) return@LaunchedEffect
        delay(2_400L)
        if (activeOverlayAd == null && System.currentTimeMillis() - lastOverlayShownAtMillis >= 30_000L) {
            val (nextAd, nextIdx) = AdSystemMath.pickNextRotatedAd(overlayPool, overlayRotationIdx)
            if (nextAd != null) {
                overlayRotationIdx = nextIdx
                lastOverlayShownAtMillis = System.currentTimeMillis()
                overlaySessionId = "ovl_${nextAd.id}_${System.currentTimeMillis()}_${UUID.randomUUID().toString().take(4)}"
                activeOverlayAd = nextAd
            }
        }
    }

    LaunchedEffect(overlayRewardToast) {
        if (!overlayRewardToast.isNullOrBlank()) {
            delay(4_000L)
            overlayRewardToast = null
        }
    }

    val navigateToAdminSection: (AdminDashboardTab) -> Unit = { tab ->
        adminViewModel.selectTab(tab)
        if (currentRoute != NitroRoutes.ADMIN_DASHBOARD) {
            navController.navigate(NitroRoutes.ADMIN_DASHBOARD) {
                popUpTo(NitroRoutes.PORTAL) { saveState = true }
                launchSingleTop = true
                restoreState = true
            }
        }
    }

    LaunchedEffect(adminState.activeScreenNotification?.id) {
        if (adminState.activeScreenNotification != null) {
            delay(5_500L)
            adminViewModel.dismissScreenNotification()
        }
    }

    Box(modifier = Modifier.fillMaxSize()) {
        Scaffold(
        containerColor = Color.Transparent,
        contentWindowInsets = WindowInsets(0, 0, 0, 0),
        bottomBar = {
            if (showAdminBottomBar) {
                NitroAdminBottomNavigationBar(
                    currentRoute = currentRoute,
                    isControlHubVisible = adminState.isControlHubVisible,
                    activeAdminTab = adminState.selectedTab,
                    pinnedTabs = adminState.pinnedTabs,
                    sectionUnseenCounts = adminState.sectionUnseenCounts,
                    unreadSupportCount = unreadAdminSupportCount,
                    isDark = colors.isDark,
                    accentCyan = colors.cyan,
                    accentGold = colors.gold,
                    mutedText = colors.textMuted,
                    onSelectHome = {
                        AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                        if (currentRoute != NitroRoutes.PORTAL) {
                            navController.navigate(NitroRoutes.PORTAL) {
                                popUpTo(NitroRoutes.PORTAL) { saveState = true }
                                launchSingleTop = true
                                restoreState = true
                            }
                        }
                    },
                    onSelectControlHub = {
                        AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                        navigateToAdminHub()
                    },
                    onSelectPinnedTab = { tab ->
                        AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                        navigateToAdminSection(tab)
                    }
                )
            } else if (showSubscriberBottomBar) {
                NitroBottomNavigationBar(
                    currentRoute = currentRoute,
                    isDark = colors.isDark,
                    accentCyan = colors.cyan,
                    accentGold = colors.gold,
                    mutedText = colors.textMuted,
                    hasLiveBroadcast = authState.liveBroadcastUrl.isNotBlank(),
                    onSelectTab = { tab ->
                        AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                        if (currentRoute != tab.route) {
                            navController.navigate(tab.route) {
                                popUpTo(NitroRoutes.PORTAL) {
                                    saveState = true
                                }
                                launchSingleTop = true
                                restoreState = true
                            }
                        }
                    },
                    onOpenLiveBroadcast = {
                        val url = authState.liveBroadcastUrl.trim()
                        if (url.isNotEmpty()) {
                            AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                            AndroidSystemBridge.openExternalUrl(context, url)
                        }
                    }
                )
            } else if (showGuestLoginBar) {
                val targetAuthRoute = if (authState.sessionState == AuthSessionState.UNVERIFIED) {
                    NitroRoutes.AUTH_VERIFY_EMAIL
                } else {
                    NitroRoutes.AUTH_LOGIN
                }
                NitroGuestLoginBottomBar(
                    isDark = colors.isDark,
                    accentCyan = colors.cyan,
                    isOnAuthScreen = currentRoute != NitroRoutes.PORTAL,
                    onClick = {
                        AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                        if (currentRoute != targetAuthRoute) {
                            navController.navigate(targetAuthRoute) {
                                launchSingleTop = true
                            }
                        }
                    }
                )
            }
        }
    ) { innerPadding ->
        NavHost(
            navController = navController,
            startDestination = NitroRoutes.AUTH_LOADING,
            enterTransition = { fadeIn() },
            exitTransition = { fadeOut() },
            modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding)
                .consumeWindowInsets(innerPadding)
        ) {
            composable(NitroRoutes.AUTH_LOADING) {
                NitroAuthSplashScreen(siteName = authState.siteName)
            }

            composable(NitroRoutes.AUTH_LOGIN) {
                LoginScreen(
                    state = authState,
                    onEmailChange = authViewModel::onLoginEmailChange,
                    onPasswordChange = authViewModel::onLoginPasswordChange,
                    onSubmitLogin = authViewModel::submitLogin,
                    onNavigateToRegister = {
                        authViewModel.clearFeedback()
                        navController.navigate(NitroRoutes.AUTH_REGISTER)
                    },
                    onNavigateToForgotPassword = {
                        authViewModel.clearFeedback()
                        navController.navigate(NitroRoutes.AUTH_FORGOT_PASSWORD)
                    },
                    onDismissDeletionNotice = authViewModel::dismissAdminDeletionNotice,
                    onToggleTheme = authViewModel::toggleTheme,
                    onBackToPortal = {
                        navController.navigate(NitroRoutes.PORTAL) {
                            popUpTo(NitroRoutes.PORTAL) { inclusive = true }
                            launchSingleTop = true
                        }
                    }
                )
            }

            composable(NitroRoutes.AUTH_REGISTER) {
                RegisterScreen(
                    state = authState,
                    onFullNameChange = authViewModel::onRegisterFullNameChange,
                    onEmailChange = authViewModel::onRegisterEmailChange,
                    onPhoneChange = authViewModel::onRegisterPhoneChange,
                    onPasswordChange = authViewModel::onRegisterPasswordChange,
                    onSubmitRegister = authViewModel::submitRegister,
                    onBackToLogin = {
                        authViewModel.clearFeedback()
                        navController.popBackStack()
                    },
                    onToggleTheme = authViewModel::toggleTheme
                )
            }

            composable(NitroRoutes.AUTH_VERIFY_EMAIL) {
                EmailVerificationScreen(
                    state = authState,
                    onCheckVerification = authViewModel::checkEmailVerification,
                    onResendEmail = authViewModel::resendVerificationEmail,
                    onSignOut = authViewModel::signOut,
                    onToggleTheme = authViewModel::toggleTheme,
                    onBackToPortal = {
                        navController.navigate(NitroRoutes.PORTAL) {
                            popUpTo(NitroRoutes.PORTAL) { inclusive = true }
                            launchSingleTop = true
                        }
                    }
                )
            }

            composable(NitroRoutes.AUTH_FORGOT_PASSWORD) {
                ForgotPasswordScreen(
                    state = authState,
                    onEmailChange = authViewModel::onResetEmailChange,
                    onSubmitReset = authViewModel::submitForgotPassword,
                    onBackToLogin = {
                        authViewModel.clearFeedback()
                        navController.popBackStack()
                    },
                    onToggleTheme = authViewModel::toggleTheme
                )
            }

            composable(NitroRoutes.PORTAL) {
                PortalScreen(
                    viewModel = portalViewModel,
                    verifiedUser = authState.currentUserProfile,
                    isAuthenticated = isVerified,
                    isVerifiedAdmin = authState.isVerifiedAdmin,
                    onOpenAdminMenu = if (authState.isVerifiedAdmin) {
                        { showAdminMenu = true }
                    } else {
                        null
                    },
                    adminMenuContent = if (authState.isVerifiedAdmin) adminMenuComposable else null,
                    onOpenSubscriberMenu = if (isVerified && !authState.isVerifiedAdmin) {
                        { showSubscriberMenu = true }
                    } else {
                        null
                    },
                    subscriberMenuContent = if (isVerified && !authState.isVerifiedAdmin) subscriberMenuComposable else null,
                    onOpenApps = { navController.navigate(NitroRoutes.APPS) },
                    onOpenUsageAnalytics = { navController.navigate(NitroRoutes.USAGE_ANALYTICS) },
                    onOpenVoucherVault = { navController.navigate(NitroRoutes.VOUCHER_VAULT) },
                    onOpenAppDataUsage = {
                        navController.navigate(NitroRoutes.APP_DATA_USAGE) {
                            popUpTo(NitroRoutes.PORTAL) { saveState = true }
                            launchSingleTop = true
                            restoreState = true
                        }
                    }
                )
            }

            composable(NitroRoutes.APP_DATA_USAGE) {
                val appUsageViewModel: AppDataUsageViewModel = viewModel(
                    factory = AppDataUsageViewModel.provideFactory(container)
                )
                AppDataUsageScreen(
                    viewModel = appUsageViewModel,
                    deepLinkAppPackage = deepLinkAppPackage,
                    onConsumeDeepLink = onConsumeDeepLink,
                    onBack = { navController.popBackStack() },
                    showBackButton = false
                )
            }

            composable(NitroRoutes.LUCK_GAMES) {
                val luckGameViewModel: LuckGameViewModel = viewModel(
                    factory = LuckGameViewModel.provideFactory(container)
                )
                LuckGamesScreen(
                    viewModel = luckGameViewModel,
                    adRepository = container.adRepository,
                    adMediaCacheManager = container.adMediaCacheManager
                )
            }

            composable(NitroRoutes.SUPPORT_CHAT) {
                val supportChatViewModel: SupportChatViewModel = viewModel(
                    factory = SupportChatViewModel.provideFactory(container)
                )
                SupportChatScreen(viewModel = supportChatViewModel)
            }

            composable(NitroRoutes.PROFILE) {
                ProfileScreen(
                    siteName = authState.siteName,
                    userProfile = authState.currentUserProfile,
                    fallbackEmail = authState.verifiedAccountEmail,
                    isVerifiedAdmin = authState.isVerifiedAdmin,
                    themeMode = authState.themeMode,
                    syncReport = authState.syncReport,
                    isManualSyncing = authState.isManualSyncing,
                    smartAlertConfig = authState.smartAlertConfig,
                    isSubmittingProfile = authState.isSubmitting,
                    customerGifts = authState.customerGifts,
                    visibleGiftsCount = authState.visibleGiftsCount,
                    onRefreshGifts = authViewModel::refreshCustomerGifts,
                    onSoftDeleteGift = authViewModel::softDeleteCustomerGift,
                    onToggleTheme = authViewModel::toggleTheme,
                    onOpenUsageAnalytics = { navController.navigate(NitroRoutes.USAGE_ANALYTICS) },
                    onOpenVoucherVault = { navController.navigate(NitroRoutes.VOUCHER_VAULT) },
                    onOpenApps = { navController.navigate(NitroRoutes.APPS) },
                    onUpdateProfile = authViewModel::updateProfileDetails,
                    onChangePassword = authViewModel::changePassword,
                    onManualSync = authViewModel::runManualSync,
                    onSaveSmartAlerts = authViewModel::saveSmartAlertConfig,
                    onVoucherLogout = portalViewModel::logout,
                    onSignOut = authViewModel::signOut,
                    onOpenAdminMenu = if (authState.isVerifiedAdmin) {
                        { showAdminMenu = true }
                    } else {
                        null
                    },
                    adminMenuContent = if (authState.isVerifiedAdmin) adminMenuComposable else null
                )
            }

            composable(NitroRoutes.USAGE_ANALYTICS) {
                val analyticsViewModel: UsageAnalyticsViewModel = viewModel(
                    factory = UsageAnalyticsViewModel.provideFactory(container)
                )
                UsageAnalyticsScreen(
                    viewModel = analyticsViewModel,
                    onOpenVault = { navController.navigate(NitroRoutes.VOUCHER_VAULT) },
                    onBack = { navController.popBackStack() }
                )
            }

            composable(NitroRoutes.VOUCHER_VAULT) {
                val vaultViewModel: VoucherVaultViewModel = viewModel(
                    factory = VoucherVaultViewModel.provideFactory(container)
                )
                VoucherVaultScreen(
                    viewModel = vaultViewModel,
                    onBack = { navController.popBackStack() }
                )
            }

            composable(NitroRoutes.APPS) {
                val appsViewModel: AppsViewModel = viewModel(
                    factory = AppsViewModel.provideFactory(container)
                )
                AppsScreen(
                    viewModel = appsViewModel,
                    onBackToPortal = { navController.popBackStack() }
                )
            }

            composable(NitroRoutes.ADMIN_DASHBOARD) {
                if (authState.isVerifiedAdmin) {
                    AdminDashboardScreen(
                        viewModel = adminViewModel,
                        siteName = authState.siteName,
                        onBack = { navController.popBackStack() },
                        onOpenAdminMenu = { showAdminMenu = true },
                        adminMenuContent = adminMenuComposable
                    )
                }
            }
        }
    }

        activeOverlayAd?.let { ovAd ->
            DynamicAdPlayer(
                ad = ovAd,
                sessionId = overlaySessionId,
                placement = AdPlacement.OVERLAY,
                adRepository = container.adRepository,
                adMediaCacheManager = container.adMediaCacheManager,
                onClose = { activeOverlayAd = null },
                onRewardClaimed = { res ->
                    if (res.claimed || res.dailyLimitReached) {
                        overlayRewardToast = res.messageAr
                    }
                    if (res.dailyLimitReached) {
                        activeOverlayAd = null
                    }
                }
            )
        }

        overlayRewardToast?.let { msg ->
            Surface(
                shape = RoundedCornerShape(14.dp),
                color = colors.emerald.copy(alpha = 0.92f),
                border = BorderStroke(1.dp, Color.White.copy(alpha = 0.35f)),
                modifier = Modifier
                    .align(Alignment.TopCenter)
                    .padding(top = 56.dp, start = 16.dp, end = 16.dp)
                    .clip(RoundedCornerShape(14.dp))
                    .clickable { overlayRewardToast = null }
            ) {
                Text(
                    text = msg,
                    color = Color.White,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Black,
                    modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp)
                )
            }
        }

        val screenNotif = adminState.activeScreenNotification
        AnimatedVisibility(
            visible = isVerified && authState.isVerifiedAdmin && screenNotif != null,
            enter = fadeIn() + slideInVertically { -it },
            exit = fadeOut() + slideOutVertically { -it },
            modifier = Modifier
                .align(Alignment.TopCenter)
                .statusBarsPadding()
                .padding(top = 10.dp, start = 12.dp, end = 12.dp)
        ) {
            if (screenNotif != null) {
                AdminScreenNotificationBanner(
                    notification = screenNotif,
                    isDark = colors.isDark,
                    accentCyan = colors.cyan,
                    dangerColor = colors.danger,
                    textPrimary = colors.textPrimary,
                    textMuted = colors.textMuted,
                    onOpen = {
                        AndroidSystemBridge.triggerHaptic(context, HapticStyle.SUCCESS)
                        navigateToAdminSection(screenNotif.tab)
                    },
                    onDismiss = {
                        AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                        adminViewModel.dismissScreenNotification()
                    }
                )
            }
        }

        if (showManualOnboardingGuide || authState.shouldShowFirstTimeOnboarding) {
            val isFirstWelcome = authState.shouldShowFirstTimeOnboarding && !showManualOnboardingGuide
            NitroOnboardingGuideDialog(
                isFirstTimeWelcome = isFirstWelcome,
                userName = authState.firstTimeWelcomeName.ifBlank {
                    authState.currentUserProfile?.fullName.orEmpty()
                },
                onDismiss = {
                    showManualOnboardingGuide = false
                    if (authState.shouldShowFirstTimeOnboarding) {
                        authViewModel.dismissFirstTimeOnboarding()
                    }
                }
            )
        }
    }
}

@Composable
private fun NitroBottomNavigationBar(
    currentRoute: String?,
    isDark: Boolean,
    accentCyan: Color,
    accentGold: Color,
    mutedText: Color,
    hasLiveBroadcast: Boolean,
    onSelectTab: (NitroBottomTab) -> Unit,
    onOpenLiveBroadcast: () -> Unit
) {
    val barBg = if (isDark) NitroPalette.PureBlack else Color(0xFFFFFFFF)
    Column(modifier = Modifier.fillMaxWidth()) {
        HorizontalDivider(
            thickness = 0.8.dp,
            color = accentCyan.copy(alpha = 0.30f)
        )
        NavigationBar(
            containerColor = barBg,
            contentColor = accentCyan,
            tonalElevation = 0.dp
        ) {
            bottomNavTabs.forEach { tab ->
                val selected = currentRoute == tab.route
                NavigationBarItem(
                    selected = selected,
                    onClick = { onSelectTab(tab) },
                    icon = {
                        Icon(
                            imageVector = tab.icon,
                            contentDescription = tab.label,
                            modifier = Modifier.size(20.dp)
                        )
                    },
                    label = {
                        Text(
                            text = tab.label,
                            fontSize = 9.sp,
                            fontWeight = if (selected) FontWeight.Black else FontWeight.SemiBold,
                            maxLines = 1,
                            softWrap = false,
                            overflow = TextOverflow.Ellipsis
                        )
                    },
                    colors = NavigationBarItemDefaults.colors(
                        selectedIconColor = accentCyan,
                        selectedTextColor = accentCyan,
                        indicatorColor = accentCyan.copy(alpha = 0.16f),
                        unselectedIconColor = mutedText,
                        unselectedTextColor = mutedText
                    )
                )
            }
            if (hasLiveBroadcast) {
                NavigationBarItem(
                    selected = false,
                    onClick = onOpenLiveBroadcast,
                    icon = {
                        Icon(
                            imageVector = Icons.Rounded.LiveTv,
                            contentDescription = "بث مباشر",
                            modifier = Modifier.size(20.dp),
                            tint = accentGold
                        )
                    },
                    label = {
                        Text(
                            text = "بث مباشر",
                            fontSize = 9.sp,
                            fontWeight = FontWeight.Black,
                            color = accentGold,
                            maxLines = 1,
                            softWrap = false,
                            overflow = TextOverflow.Ellipsis
                        )
                    },
                    colors = NavigationBarItemDefaults.colors(
                        selectedIconColor = accentGold,
                        selectedTextColor = accentGold,
                        indicatorColor = accentGold.copy(alpha = 0.16f),
                        unselectedIconColor = accentGold,
                        unselectedTextColor = accentGold
                    )
                )
            }
        }
    }
}

@Composable
private fun NitroGuestLoginBottomBar(
    isDark: Boolean,
    accentCyan: Color,
    isOnAuthScreen: Boolean,
    onClick: () -> Unit
) {
    val barBg = if (isDark) NitroPalette.PureBlack else Color(0xFFFFFFFF)
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .background(barBg)
    ) {
        HorizontalDivider(
            thickness = 0.8.dp,
            color = accentCyan.copy(alpha = 0.30f)
        )
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .navigationBarsPadding()
                .padding(horizontal = 16.dp, vertical = 10.dp),
            contentAlignment = Alignment.Center
        ) {
            Surface(
                shape = RoundedCornerShape(14.dp),
                color = if (isOnAuthScreen) accentCyan.copy(alpha = 0.24f) else accentCyan.copy(alpha = 0.16f),
                border = BorderStroke(1.2.dp, accentCyan.copy(alpha = 0.60f)),
                modifier = Modifier
                    .fillMaxWidth()
                    .defaultMinSize(minHeight = 48.dp)
                    .clip(RoundedCornerShape(14.dp))
                    .clickable(onClick = onClick)
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 16.dp, vertical = 12.dp),
                    horizontalArrangement = Arrangement.Center,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Icon(
                        imageVector = Icons.Rounded.Login,
                        contentDescription = null,
                        tint = accentCyan,
                        modifier = Modifier.size(18.dp)
                    )
                    Spacer(modifier = Modifier.width(8.dp))
                    Text(
                        text = "قم بتسجيل الدخول",
                        color = accentCyan,
                        fontSize = 14.sp,
                        fontWeight = FontWeight.Black
                    )
                }
            }
        }
    }
}


@Composable
private fun NitroSubscriberDropdownMenu(
    expanded: Boolean,
    onDismiss: () -> Unit,
    onOpenGuide: () -> Unit,
    onOpenApps: () -> Unit,
    onOpenUsageAnalytics: () -> Unit
) {
    val colors = LocalNitroColors.current
    DropdownMenu(
        expanded = expanded,
        onDismissRequest = onDismiss,
        containerColor = if (colors.isDark) Color(0xFF0A101E) else Color.White
    ) {
        DropdownMenuItem(
            text = {
                Text(
                    text = "تعليمات",
                    color = colors.cyan,
                    fontSize = 12.5.sp,
                    fontWeight = FontWeight.Black
                )
            },
            leadingIcon = {
                Icon(
                    imageVector = Icons.Rounded.Info,
                    contentDescription = null,
                    tint = colors.cyan,
                    modifier = Modifier.size(18.dp)
                )
            },
            onClick = onOpenGuide
        )
        HorizontalDivider(color = colors.divider)
        DropdownMenuItem(
            text = {
                Text(
                    text = "تطبيقات الشبكة",
                    color = colors.textPrimary,
                    fontSize = 12.5.sp,
                    fontWeight = FontWeight.Bold
                )
            },
            leadingIcon = {
                Icon(
                    imageVector = Icons.Rounded.Smartphone,
                    contentDescription = null,
                    tint = colors.gold,
                    modifier = Modifier.size(18.dp)
                )
            },
            onClick = onOpenApps
        )
        DropdownMenuItem(
            text = {
                Text(
                    text = "تحليلات الاستهلاك",
                    color = colors.textPrimary,
                    fontSize = 12.5.sp,
                    fontWeight = FontWeight.Bold
                )
            },
            leadingIcon = {
                Icon(
                    imageVector = Icons.Rounded.DataUsage,
                    contentDescription = null,
                    tint = colors.cyan,
                    modifier = Modifier.size(18.dp)
                )
            },
            onClick = onOpenUsageAnalytics
        )
    }
}

@Composable
private fun NitroAdminDropdownMenu(
    expanded: Boolean,
    onDismiss: () -> Unit,
    adminEmail: String,
    currentRoute: String?,
    onOpenProfile: () -> Unit,
    onOpenGuide: () -> Unit,
    onSignOut: () -> Unit
) {
    val colors = LocalNitroColors.current
    DropdownMenu(
        expanded = expanded,
        onDismissRequest = onDismiss,
        containerColor = if (colors.isDark) Color(0xFF0A101E) else Color.White
    ) {
        Column(modifier = Modifier.padding(horizontal = 14.dp, vertical = 8.dp)) {
            Row(
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Icon(
                    imageVector = Icons.Rounded.AdminPanelSettings,
                    contentDescription = null,
                    tint = colors.gold,
                    modifier = Modifier.size(16.dp)
                )
                Text(
                    text = "قائمة الإدارة العليا MT",
                    color = colors.gold,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Black
                )
            }
            Spacer(modifier = Modifier.height(2.dp))
            Text(
                text = adminEmail,
                color = colors.textMuted,
                fontSize = 10.5.sp,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
        HorizontalDivider(color = colors.divider)

        DropdownMenuItem(
            text = {
                Text(
                    text = "حسابي (MT)",
                    color = if (currentRoute == NitroRoutes.PROFILE) colors.cyan else colors.textPrimary,
                    fontSize = 12.5.sp,
                    fontWeight = FontWeight.Bold
                )
            },
            leadingIcon = {
                Icon(
                    imageVector = Icons.Rounded.Person,
                    contentDescription = null,
                    tint = if (currentRoute == NitroRoutes.PROFILE) colors.cyan else colors.gold,
                    modifier = Modifier.size(18.dp)
                )
            },
            onClick = onOpenProfile
        )

        DropdownMenuItem(
            text = {
                Text(
                    text = "تعليمات",
                    color = colors.cyan,
                    fontSize = 12.5.sp,
                    fontWeight = FontWeight.Bold
                )
            },
            leadingIcon = {
                Icon(
                    imageVector = Icons.Rounded.Info,
                    contentDescription = null,
                    tint = colors.cyan,
                    modifier = Modifier.size(18.dp)
                )
            },
            onClick = onOpenGuide
        )

        HorizontalDivider(color = colors.divider)

        DropdownMenuItem(
            text = {
                Text(
                    text = "تسجيل الخروج",
                    color = colors.danger,
                    fontSize = 12.5.sp,
                    fontWeight = FontWeight.Black
                )
            },
            leadingIcon = {
                Icon(
                    imageVector = Icons.Rounded.Logout,
                    contentDescription = null,
                    tint = colors.danger,
                    modifier = Modifier.size(18.dp)
                )
            },
            onClick = onSignOut
        )
    }
}

@Composable
private fun AdminScreenNotificationBanner(
    notification: AdminScreenNotification,
    isDark: Boolean,
    accentCyan: Color,
    dangerColor: Color,
    textPrimary: Color,
    textMuted: Color,
    onOpen: () -> Unit,
    onDismiss: () -> Unit
) {
    Surface(
        shape = RoundedCornerShape(18.dp),
        color = if (isDark) Color(0xF00B101D) else Color(0xF5FFFFFF),
        border = BorderStroke(1.2.dp, accentCyan.copy(alpha = 0.55f)),
        shadowElevation = 10.dp,
        modifier = Modifier.fillMaxWidth()
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 10.dp, vertical = 9.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Surface(
                shape = RoundedCornerShape(11.dp),
                color = accentCyan.copy(alpha = 0.16f),
                border = BorderStroke(1.dp, accentCyan.copy(alpha = 0.40f)),
                modifier = Modifier.size(36.dp)
            ) {
                Box(contentAlignment = Alignment.Center) {
                    Icon(
                        imageVector = adminControlSectionIcon(notification.tab),
                        contentDescription = null,
                        tint = accentCyan,
                        modifier = Modifier.size(18.dp)
                    )
                }
            }

            Column(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(1.dp)
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(4.dp)
                ) {
                    Text(
                        text = notification.headline,
                        color = textPrimary,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Black,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f, fill = false)
                    )
                    if (notification.deltaCount > 1) {
                        Text(
                            text = "+${notification.deltaCount}",
                            color = dangerColor,
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Black
                        )
                    }
                }
                Text(
                    text = notification.summary,
                    color = textMuted,
                    fontSize = 10.5.sp,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            }

            Surface(
                shape = RoundedCornerShape(10.dp),
                color = accentCyan.copy(alpha = 0.18f),
                border = BorderStroke(1.dp, accentCyan.copy(alpha = 0.45f)),
                modifier = Modifier
                    .clip(RoundedCornerShape(10.dp))
                    .clickable(onClick = onOpen)
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 9.dp, vertical = 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(3.dp)
                ) {
                    Text(
                        text = "فتح ${notification.sectionTitle}",
                        color = accentCyan,
                        fontSize = 10.5.sp,
                        fontWeight = FontWeight.Black,
                        maxLines = 1
                    )
                    Icon(
                        imageVector = Icons.Rounded.ChevronLeft,
                        contentDescription = null,
                        tint = accentCyan,
                        modifier = Modifier.size(14.dp)
                    )
                }
            }

            Surface(
                shape = CircleShape,
                color = Color.Transparent,
                modifier = Modifier
                    .size(30.dp)
                    .clip(CircleShape)
                    .clickable(onClick = onDismiss)
            ) {
                Box(contentAlignment = Alignment.Center) {
                    Icon(
                        imageVector = Icons.Rounded.Close,
                        contentDescription = "إغلاق الإشعار",
                        tint = textMuted,
                        modifier = Modifier.size(16.dp)
                    )
                }
            }
        }
    }
}

@Composable
private fun NitroAdminBottomNavigationBar(
    currentRoute: String?,
    isControlHubVisible: Boolean,
    activeAdminTab: AdminDashboardTab,
    pinnedTabs: List<AdminDashboardTab>,
    sectionUnseenCounts: Map<AdminDashboardTab, Int>,
    unreadSupportCount: Int,
    isDark: Boolean,
    accentCyan: Color,
    accentGold: Color,
    mutedText: Color,
    onSelectHome: () -> Unit,
    onSelectControlHub: () -> Unit,
    onSelectPinnedTab: (AdminDashboardTab) -> Unit
) {
    val barBg = if (isDark) NitroPalette.PureBlack else Color(0xFFFFFFFF)
    val cleanPinned = AdminControlHubMath.sanitizePinnedTabList(
        pinnedTabs,
        AdminControlHubMath.MAX_PINNED_SECTIONS
    )
    val hasPinned = cleanPinned.isNotEmpty()
    val totalBadgeCount = maxOf(
        unreadSupportCount,
        AdminSectionAlertsMath.totalUnseenCount(sectionUnseenCounts)
    )
    val isHomeSelected = currentRoute == NitroRoutes.PORTAL
    val isPinnedFocused = currentRoute == NitroRoutes.ADMIN_DASHBOARD &&
        !isControlHubVisible &&
        activeAdminTab in cleanPinned
    val isHubSelected = currentRoute == NitroRoutes.ADMIN_DASHBOARD && !isPinnedFocused
    val unselectedFill = if (isDark) Color.White.copy(alpha = 0.04f) else Color(0xFFF1F5F9)
    val unselectedBorder = if (isDark) Color.White.copy(alpha = 0.09f) else Color(0x1F0F172A)

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .background(barBg)
            .navigationBarsPadding()
    ) {
        HorizontalDivider(
            thickness = 0.8.dp,
            color = accentGold.copy(alpha = 0.35f)
        )
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = if (hasPinned) 8.dp else 12.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(if (hasPinned) 6.dp else 10.dp)
        ) {
            Surface(
                shape = RoundedCornerShape(16.dp),
                color = if (isHomeSelected) accentCyan.copy(alpha = 0.16f) else unselectedFill,
                border = BorderStroke(
                    1.dp,
                    if (isHomeSelected) accentCyan.copy(alpha = 0.55f) else unselectedBorder
                ),
                modifier = Modifier
                    .weight(1f)
                    .defaultMinSize(minHeight = 48.dp)
                    .clip(RoundedCornerShape(16.dp))
                    .clickable(onClick = onSelectHome)
            ) {
                if (hasPinned) {
                    Column(
                        modifier = Modifier.padding(horizontal = 4.dp, vertical = 7.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(2.dp)
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.Home,
                            contentDescription = "الرئيسية",
                            tint = if (isHomeSelected) accentCyan else mutedText,
                            modifier = Modifier.size(18.dp)
                        )
                        Text(
                            text = "الرئيسية",
                            color = if (isHomeSelected) accentCyan else mutedText,
                            fontSize = 10.sp,
                            fontWeight = if (isHomeSelected) FontWeight.Black else FontWeight.Bold,
                            maxLines = 1,
                            softWrap = false,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                } else {
                    Row(
                        modifier = Modifier.padding(horizontal = 14.dp, vertical = 11.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.Center
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.Home,
                            contentDescription = "الرئيسية",
                            tint = if (isHomeSelected) accentCyan else mutedText,
                            modifier = Modifier.size(18.dp)
                        )
                        Spacer(modifier = Modifier.width(6.dp))
                        Text(
                            text = "الرئيسية",
                            color = if (isHomeSelected) accentCyan else mutedText,
                            fontSize = 12.sp,
                            fontWeight = if (isHomeSelected) FontWeight.Black else FontWeight.Bold,
                            maxLines = 1,
                            softWrap = false,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }
            }

            Surface(
                shape = RoundedCornerShape(16.dp),
                color = if (isHubSelected) accentGold.copy(alpha = 0.18f) else unselectedFill,
                border = BorderStroke(
                    1.dp,
                    if (isHubSelected) accentGold.copy(alpha = 0.60f) else unselectedBorder
                ),
                modifier = Modifier
                    .weight(1f)
                    .defaultMinSize(minHeight = 48.dp)
                    .clip(RoundedCornerShape(16.dp))
                    .clickable(onClick = onSelectControlHub)
            ) {
                if (hasPinned) {
                    Column(
                        modifier = Modifier.padding(horizontal = 4.dp, vertical = 7.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(2.dp)
                    ) {
                        Box(contentAlignment = Alignment.TopEnd) {
                            Icon(
                                imageVector = Icons.Rounded.Dashboard,
                                contentDescription = "لوحة التحكم",
                                tint = if (isHubSelected) accentGold else mutedText,
                                modifier = Modifier.size(18.dp)
                            )
                            if (totalBadgeCount > 0) {
                                Surface(
                                    shape = CircleShape,
                                    color = NitroPalette.RoseOffline,
                                    modifier = Modifier.offset(x = 6.dp, y = (-4).dp)
                                ) {
                                    Text(
                                        text = if (totalBadgeCount > 99) "99+" else "$totalBadgeCount",
                                        color = Color.White,
                                        fontSize = 8.sp,
                                        fontWeight = FontWeight.Black,
                                        modifier = Modifier.padding(horizontal = 4.dp, vertical = 0.5.dp)
                                    )
                                }
                            }
                        }
                        Text(
                            text = "لوحة التحكم",
                            color = if (isHubSelected) accentGold else mutedText,
                            fontSize = 10.sp,
                            fontWeight = if (isHubSelected) FontWeight.Black else FontWeight.Bold,
                            maxLines = 1,
                            softWrap = false,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                } else {
                    Row(
                        modifier = Modifier.padding(horizontal = 14.dp, vertical = 11.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.Center
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.Dashboard,
                            contentDescription = "لوحة التحكم",
                            tint = if (isHubSelected) accentGold else mutedText,
                            modifier = Modifier.size(18.dp)
                        )
                        Spacer(modifier = Modifier.width(6.dp))
                        Text(
                            text = "لوحة التحكم",
                            color = if (isHubSelected) accentGold else mutedText,
                            fontSize = 12.sp,
                            fontWeight = if (isHubSelected) FontWeight.Black else FontWeight.Bold,
                            maxLines = 1,
                            softWrap = false,
                            overflow = TextOverflow.Ellipsis
                        )
                        if (totalBadgeCount > 0) {
                            Spacer(modifier = Modifier.width(6.dp))
                            Surface(
                                shape = RoundedCornerShape(8.dp),
                                color = NitroPalette.RoseOffline
                            ) {
                                Text(
                                    text = if (totalBadgeCount > 99) "99+" else "$totalBadgeCount",
                                    color = Color.White,
                                    fontSize = 9.5.sp,
                                    fontWeight = FontWeight.Black,
                                    modifier = Modifier.padding(horizontal = 5.dp, vertical = 1.dp)
                                )
                            }
                        }
                    }
                }
            }

            cleanPinned.forEach { tab ->
                val meta = AdminControlHubMath.sectionMeta(tab)
                val isSelected = currentRoute == NitroRoutes.ADMIN_DASHBOARD &&
                    !isControlHubVisible &&
                    activeAdminTab == tab
                val badgeCount = if (tab == AdminDashboardTab.INBOX) {
                    maxOf(unreadSupportCount, sectionUnseenCounts[AdminDashboardTab.INBOX] ?: 0)
                } else {
                    (sectionUnseenCounts[tab] ?: 0).coerceAtLeast(0)
                }

                Surface(
                    shape = RoundedCornerShape(16.dp),
                    color = if (isSelected) accentGold.copy(alpha = 0.20f) else unselectedFill,
                    border = BorderStroke(
                        1.dp,
                        if (isSelected) accentGold.copy(alpha = 0.65f) else unselectedBorder
                    ),
                    modifier = Modifier
                        .weight(1f)
                        .defaultMinSize(minHeight = 48.dp)
                        .clip(RoundedCornerShape(16.dp))
                        .clickable { onSelectPinnedTab(tab) }
                ) {
                    Column(
                        modifier = Modifier.padding(horizontal = 4.dp, vertical = 7.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(2.dp)
                    ) {
                        Box(contentAlignment = Alignment.TopEnd) {
                            Icon(
                                imageVector = adminControlSectionIcon(tab),
                                contentDescription = meta.shortTitle,
                                tint = if (isSelected) accentGold else mutedText,
                                modifier = Modifier.size(18.dp)
                            )
                            if (badgeCount > 0) {
                                Surface(
                                    shape = CircleShape,
                                    color = NitroPalette.RoseOffline,
                                    modifier = Modifier.offset(x = 6.dp, y = (-4).dp)
                                ) {
                                    Text(
                                        text = if (badgeCount > 99) "99+" else "$badgeCount",
                                        color = Color.White,
                                        fontSize = 8.sp,
                                        fontWeight = FontWeight.Black,
                                        modifier = Modifier.padding(horizontal = 4.dp, vertical = 0.5.dp)
                                    )
                                }
                            }
                        }
                        Text(
                            text = meta.shortTitle,
                            color = if (isSelected) accentGold else mutedText,
                            fontSize = 10.sp,
                            fontWeight = if (isSelected) FontWeight.Black else FontWeight.Bold,
                            maxLines = 1,
                            softWrap = false,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun NitroAuthSplashScreen(siteName: String) {
    val colors = LocalNitroColors.current
    NitroAmbientBackground {
        Box(
            modifier = Modifier.fillMaxSize(),
            contentAlignment = Alignment.Center
        ) {
            Column(
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(16.dp)
            ) {
                NitroCyberEmblem(
                    siteName = siteName,
                    width = 160.dp,
                    height = 68.dp
                )
                CircularProgressIndicator(
                    color = colors.cyan,
                    strokeWidth = 2.4.dp,
                    modifier = Modifier.size(28.dp)
                )
                Text(
                    text = "جاري التحقق من حالة الحساب...",
                    color = colors.textMuted,
                    fontSize = 12.5.sp,
                    fontWeight = FontWeight.Bold
                )
            }
        }
    }
}
