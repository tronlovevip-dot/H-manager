import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  CinematicRouteStage,
  DepthRecessShell,
} from './motion/MotionPrimitives';
import { SHEET_PANEL_VARIANTS } from '../lib/motion';
import { Ban, BellOff, BellRing, CheckCircle2, MoonStar, RefreshCw, Wifi, X } from 'lucide-react';
import type { HotspotConfig } from '../types/hotspot';
import type { ThemeMode } from '../utils/themeMode';
import type {
  AdCampaignInput,
  AdRewardClaimResult,
  AdminCustomerRecord,
  AdminTabSection,
  AppUsagePeriod,
  ChatMessage,
  GameWinnerRecord,
  PortalBottomTab,
  PortalSubRoute,
  PublicWinnerEntry,
  UsagePeriodFilter,
} from '../types/nitroFeatures';
import { clampRevealThresholdPercent } from '../utils/wheelControlLogic';
import {
  deleteAdCampaign,
  fetchAdDailyStatsOnce,
  saveAdCampaign,
  setAdArchived,
  toggleAdEnabled,
} from '../services/adSystemService';
import {
  createEncryptedMasterBackup,
  loadPendingSyncQueue,
  upsertLocalCustomer,
} from '../services/localNitroDb';
import {
  loadPersistedNotifiedSupportIds,
  persistNotifiedSupportIds,
  selectCustomerSupportNotificationsToDispatch,
} from '../utils/customerSupportNotificationLogic';
import {
  changeUserPassword,
  checkCurrentEmailVerification,
  completeGoogleUserProfile,
  loginUserAccount,
  loginWithGooglePopup,
  logoutAccount,
  reauthenticateCurrentUserPassword,
  registerUserAccount,
  resendCurrentVerificationEmail,
  sendPasswordReset,
  updateUserProfileDetails,
} from '../services/nitroFirebaseService';
import { syncPortalStateAfterCustomerRename } from '../services/customerNameSyncService';
import { resolvePortalPublicWinnersList } from '../utils/customerNameSyncLogic';
import {
  savePortalMediaConfig,
  subscribePortalMedia,
  uploadPortalMediaFile,
} from '../services/portalMediaService';
import {
  persistLocalHotspotConfig,
  subscribePortalContent,
} from '../services/portalContentService';
import {
  loadCachedSupportAdminName,
  subscribeSupportProfile,
} from '../services/supportProfileService';
import { normalizeSupportAdminDisplayName } from '../utils/supportProfileLogic';
import { acknowledgeWeeklyWinnerDelivery } from '../services/weeklyWinnerRewardsService';
import {
  applyDropdownContentToConfig,
  type PortalDropdownContentConfig,
} from '../utils/dropdownContentLogic';
import {
  loadPreferredSpeedValue,
  savePreferredSpeedValue,
} from '../utils/predictiveIntelligenceLogic';
import {
  DEFAULT_PORTAL_MEDIA_CONFIG,
  filterAvailableSliderImages,
  type PortalMediaConfig,
} from '../utils/portalMediaLogic';
import { resolveAuthorizedPortalRoute } from '../utils/adminAuthLogic';
import { AndroidBridge } from '../utils/androidBridge';
import {
  initializePushNotifications,
  subscribeActiveBroadcastBanner,
  subscribeForegroundPushMessages,
  subscribePushActionNavigation,
  syncRegisteredDeviceTokenRole,
} from '../services/pushNotifications';
import {
  isBroadcastAlertActive,
  resolvePushActionDestination,
  type ActiveBroadcastBannerRecord,
  type ForegroundPushMessage,
} from '../utils/pushNotificationsLogic';
import {
  resolveNotificationDeepLinkTarget,
  type NotificationDeepLinkPayload,
} from '../utils/sessionAlertsLogic';
import {
  hasMandatoryPostSignupPermissionsGranted,
  markPostSignupPermissionsCompleted,
  markPostSignupPermissionsPending,
  shouldAutoShowFirstLaunchPermissions,
  shouldEnforceMandatoryPostSignupPermissions,
} from '../utils/permissionsOnboardingLogic';
import { BroadcastTickerBar } from './portal/BroadcastTickerBar';
import {
  formatCountdown,
  parseDurationToSeconds,
  resolveHeaderAccountLabel,
} from '../utils/hotspotLogic';
import {
  countUnreadAdminSupportMessages,
  getLatestTenWinners,
  getTotalUnreadSupportCount,
} from '../utils/adminManagementLogic';
import { useAuthDomain } from '../state/useAuthDomain';
import { useRoleScopedDataDomain } from '../state/useRoleScopedDataDomain';
import { useCustomerWifiCapture } from '../hooks/useCustomerWifiCapture';
import { useCustomerAppUsageSync } from '../hooks/useCustomerAppUsageSync';
import { useAdsAndRewardsDomain } from '../state/useAdsAndRewardsDomain';
import { useHotspotSessionDomain } from '../state/useHotspotSessionDomain';
import { useWeeklyRewardsDomain } from '../state/useWeeklyRewardsDomain';
import { useMultiUseProtection } from '../hooks/useMultiUseProtection';
import { useNetworkGuard } from '../hooks/useNetworkGuard';
import { getNitroLockedSectionLabelAr } from '../utils/networkGuardLogic';
import {
  BACK_PRIORITY_MODAL,
  BACK_PRIORITY_ROUTE,
  BACK_PRIORITY_SUBVIEW,
  useHardwareBackHandler,
} from '../utils/hardwareBackNavigation';
import { ErrorBoundary } from './ErrorBoundary';
import { NitroNetworkSectionLockCard } from './portal/NitroNetworkSectionLockCard';
import { NeonParticleField } from './portal/NeonParticleField';
import { VoucherCommandDeck } from './portal/VoucherCommandDeck';
import { SpeedSelectorGrid } from './portal/SpeedSelectorGrid';
import { DataSaverModule } from './portal/DataSaverModule';
import {
  WeeklyWinnerHomeBanner,
  WinnerPrizeNoticeCard,
} from './portal/WeeklyWinnerHomeBanner';
import { UtilityActionGrid } from './portal/UtilityActionGrid';
import { UtilitySideDrawerTrigger } from './portal/UtilitySideDrawer';
import {
  hasSeenAccountOnboarding,
  isAccountOnboardingPending,
  markAccountOnboardingPending,
  markAccountOnboardingSeen,
} from '../utils/onboardingLogic';
import { LiveSessionTelemetry } from './portal/LiveSessionTelemetry';
import { ConnectedWelcomeCard } from './portal/ConnectedWelcomeCard';
import { ConnectionStatusCard } from './portal/ConnectionStatusCard';
import { usePostLoginWelcomeFlow } from '../hooks/usePostLoginWelcomeFlow';
import type { BottomSheetKind } from './portal/InfoBottomSheets';
import { BottomNavBar } from './portal/BottomNavBar';
import { useBottomNavPopoverActions } from '../hooks/useBottomNavPopoverActions';
import {
  loadStoredConsumptionSubTab,
  saveStoredConsumptionSubTab,
} from '../utils/bottomNavPopoverLogic';
import { HudToastStack } from './portal/HudToastStack';
import {
  isProtectedNoirRoute,
  NoirProtectedBoundary,
} from '../design-system';
import {
  isDisableNotificationsGuideDeepLink,
  isNotificationsSnoozed,
  NITRO_NOTIFICATION_BRAND_TITLE_AR,
  NOTIFICATION_ACTION_DISABLE_LABEL_AR,
  NOTIFICATION_ACTION_SNOOZE_LABEL_AR,
  NOTIFICATION_SNOOZE_CONFIRMATION_AR,
  NOTIFICATION_SNOOZE_EVENT_NAME,
  NOTIFICATION_SNOOZE_HOURS,
  normalizeSnoozeUntilMillis,
} from '../utils/notificationSnoozeLogic';

import { usePortalSupportActions } from '../hooks/usePortalSupportActions';
import { usePortalAdminMutationHandlers } from '../hooks/usePortalAdminMutationHandlers';
import { usePortalAdminRouteHandlers } from '../hooks/usePortalAdminRouteHandlers';
import {
  AdDisplayOverlay,
  AdminDashboardView,
  AdminSectionNotificationBanner,
  ConnectionDiagnosticsModal,
  ConsumptionHubView,
  DisableNotificationsGuideModal,
  FirstLaunchPermissionsModal,
  LuckGamesView,
  ProfileAuthView,
  RewardsHubView,
  SectionLoadingFallback,
  SubscriberMoreView,
  SubscriberSettingsView,
  SupportChatView,
  VoucherProtectionPage,
} from './portal/PortalLazyComponents';
import {
  flushOfflineOutbox,
  initOfflineOutboxAutoFlush,
} from '../services/offlineOutboxService';
import { PortalOverlaysHost } from './portal/PortalOverlaysHost';
import { AppUpdateProgressCard } from './portal/AppUpdateProgressCard';
import { useAppUpdateProgress } from '../hooks/useAppUpdateProgress';
import type { ConsumptionHubSubTab } from './portal/ConsumptionHubView';
import {
  getIdlePreloadTargets,
  scheduleIdlePrefetch,
  scrollToTopInstant,
  type PreloadTargetId,
} from '../utils/sectionPreloadLogic';
import {
  resolveAmbientMood,
  type AmbientMeshMood,
} from '../utils/ambientMeshLogic';


interface PortalPreviewProps {
  config: HotspotConfig;
  onUpdateConfig?: (next: HotspotConfig) => void;
  themeMode?: ThemeMode;
  onToggleThemeMode?: () => void;
  onAmbientMoodChange?: (mood: AmbientMeshMood) => void;
}

export function PortalPreview({
  config: initialConfig,
  onUpdateConfig,
  themeMode = 'light',
  onToggleThemeMode,
  onAmbientMoodChange,
}: PortalPreviewProps) {
  const [portalContentOverride, setPortalContentOverride] =
    useState<PortalDropdownContentConfig | null>(null);
  const config = useMemo(
    () =>
      portalContentOverride
        ? applyDropdownContentToConfig(initialConfig, portalContentOverride)
        : initialConfig,
    [initialConfig, portalContentOverride]
  );

  const [activeRoute, setActiveRoute] = useState<PortalSubRoute>('home');
  const appUpdate = useAppUpdateProgress();
  const [profileAuthMode, setProfileAuthMode] = useState<'login' | 'register'>('login');
  const [profileAuthModeSignal, setProfileAuthModeSignal] = useState(0);
  const [activeSheet, setActiveSheet] = useState<BottomSheetKind>(null);
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [diagnosticsModalOpen, setDiagnosticsModalOpen] = useState(false);
  const [sideDrawerOpen, setSideDrawerOpen] = useState(false);
  const [onboardingGuideOpen, setOnboardingGuideOpen] = useState(false);
  const [onboardingIsFirstTime, setOnboardingIsFirstTime] = useState(false);
  const [onboardingTargetUid, setOnboardingTargetUid] = useState('');
  const [onboardingTargetName, setOnboardingTargetName] = useState('');
  const [mandatoryPostSignupPermissions, setMandatoryPostSignupPermissions] =
    useState<boolean>(false);
  const [sliderHidden, setSliderHidden] = useState(false);
  const [usagePeriod, setUsagePeriod] = useState<UsagePeriodFilter>('daily');
  const [appUsagePeriod, setAppUsagePeriod] = useState<AppUsagePeriod>('today');
  const [consumptionSubTab, setConsumptionSubTabState] =
    useState<ConsumptionHubSubTab>(() => loadStoredConsumptionSubTab());
  const setConsumptionSubTab = useCallback((nextTab: ConsumptionHubSubTab) => {
    setConsumptionSubTabState(nextTab);
    saveStoredConsumptionSubTab(nextTab);
  }, []);
  const [consumptionSubTabSignal, setConsumptionSubTabSignal] = useState(0);
  const [rewardsHubResetSignal, setRewardsHubResetSignal] = useState(0);
  const [highlightedAppPackage, setHighlightedAppPackage] = useState<string | null>(null);
  const [pendingDeepLink, setPendingDeepLink] =
    useState<NotificationDeepLinkPayload | null>(() => {
      if (typeof window === 'undefined') return null;
      const buffered = (
        window as Window & {
          __NITRO_PENDING_DEEP_LINK__?: NotificationDeepLinkPayload | null;
        }
      ).__NITRO_PENDING_DEEP_LINK__;
      return buffered && typeof buffered === 'object' ? buffered : null;
    });
  const [pendingQuickLoginReason, setPendingQuickLoginReason] = useState<
    'quota_exhausted' | 'time_expired' | null
  >(null);
  const [pendingPortalLoginRedirect, setPendingPortalLoginRedirect] =
    useState(false);
  const [pendingConnectionStatusRedirect, setPendingConnectionStatusRedirect] =
    useState(false);
  const [fallbackSessionStartMillis, setFallbackSessionStartMillis] = useState<number | null>(null);
  const [adminChatTarget, setAdminChatTarget] = useState<{
    uid: string;
    userName: string;
    userPhone: string;
  } | null>(null);
  const [isChatSending, setIsChatSending] = useState(false);
  const [toastNotice, setToastNotice] = useState<string | null>(null);
  const [portalMedia, setPortalMedia] = useState<PortalMediaConfig>(
    DEFAULT_PORTAL_MEDIA_CONFIG
  );
  const [supportAdminDisplayName, setSupportAdminDisplayName] = useState<string>(
    () => loadCachedSupportAdminName()
  );

  const showBriefNotice = useCallback((msg: string) => {
    setToastNotice(msg);
    window.setTimeout(() => {
      setToastNotice((prev) => (prev === msg ? null : prev));
    }, 3200);
  }, []);

  const initialConfigRef = useRef(initialConfig);
  initialConfigRef.current = initialConfig;
  const onUpdateConfigRef = useRef(onUpdateConfig);
  onUpdateConfigRef.current = onUpdateConfig;

  // Cloud Portal Media, Dropdown Content & Support Admin Display Name Subscriptions
  useEffect(() => {
    return subscribePortalMedia(setPortalMedia);
  }, []);

  useEffect(() => {
    return subscribeSupportProfile(setSupportAdminDisplayName);
  }, []);

  useEffect(() => {
    return subscribePortalContent((remoteContent) => {
      setPortalContentOverride(remoteContent);
      const merged = applyDropdownContentToConfig(
        initialConfigRef.current,
        remoteContent
      );
      persistLocalHotspotConfig(merged);
      onUpdateConfigRef.current?.(merged);
    });
  }, []);

  // 1. Auth & Cloud Admin Domain
  const {
    firebaseUser,
    authState,
    setAuthState,
    userProfile,
    setUserProfile,
    isCloudAdmin,
    adminCheckResolvedUid,
    isVerifiedSession,
    needsGoogleProfileCompletion,
    localActorUid,
    resolvedAccountName,
  } = useAuthDomain({ onBriefNotice: showBriefNotice });

  const effectiveAdminDisplayName = normalizeSupportAdminDisplayName(
    isCloudAdmin
      ? userProfile?.fullName?.trim() || supportAdminDisplayName
      : supportAdminDisplayName
  );

  const {
    sectionLock,
    isRechecking: isRecheckingNetwork,
    recheckNow: recheckNetworkNow,
    openWifiSettings: openNetworkWifiSettings,
  } = useNetworkGuard(isCloudAdmin);

  const openOnboardingGuide = useCallback(
    (opts?: { firstTime?: boolean; uid?: string; userName?: string }) => {
      setOnboardingIsFirstTime(Boolean(opts?.firstTime));
      setOnboardingTargetUid(opts?.uid ?? firebaseUser?.uid ?? '');
      setOnboardingTargetName(
        opts?.userName ?? resolvedAccountName ?? ''
      );
      setOnboardingGuideOpen(true);
    },
    [firebaseUser?.uid, resolvedAccountName]
  );

  const closeOnboardingGuide = useCallback(() => {
    const uidToMark = onboardingTargetUid || firebaseUser?.uid || '';
    if (uidToMark) {
      markAccountOnboardingSeen(uidToMark);
    }
    setOnboardingGuideOpen(false);
    setOnboardingIsFirstTime(false);
  }, [onboardingTargetUid, firebaseUser?.uid]);

  useEffect(() => {
    if (
      !isVerifiedSession ||
      isCloudAdmin ||
      !firebaseUser?.uid ||
      onboardingGuideOpen ||
      mandatoryPostSignupPermissions
    ) {
      return;
    }
    if (
      shouldEnforceMandatoryPostSignupPermissions({
        uid: firebaseUser.uid,
        isCloudAdmin,
        hasNativeAndroidBridge: AndroidBridge.hasNativeInterface(),
        status: AndroidBridge.getPermissionsStatus(),
      })
    ) {
      return;
    }
    if (isAccountOnboardingPending(firebaseUser.uid)) {
      openOnboardingGuide({
        firstTime: true,
        uid: firebaseUser.uid,
        userName: resolvedAccountName,
      });
    }
  }, [
    isVerifiedSession,
    isCloudAdmin,
    firebaseUser?.uid,
    resolvedAccountName,
    onboardingGuideOpen,
    mandatoryPostSignupPermissions,
    openOnboardingGuide,
  ]);

  // Capture all incoming notification deep links immediately (even before Firebase Auth finishes restoring)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const win = window as Window & {
      __NITRO_PENDING_DEEP_LINK__?: NotificationDeepLinkPayload | null;
    };
    if (win.__NITRO_PENDING_DEEP_LINK__) {
      setPendingDeepLink(win.__NITRO_PENDING_DEEP_LINK__);
    }
    const handleDeepLink = (event: Event) => {
      const detail = (
        event as CustomEvent<NotificationDeepLinkPayload | undefined>
      ).detail;
      if (!detail || typeof detail !== 'object') return;
      setPendingDeepLink({
        route: detail.route ?? '',
        packageName: detail.packageName ?? '',
        alertType: detail.alertType ?? '',
      });
    };
    window.addEventListener('nitro:deep-link', handleDeepLink);
    return () => window.removeEventListener('nitro:deep-link', handleDeepLink);
  }, []);

  // Automatically flush queued offline cloud actions on reconnect, resume, or verified session login
  useEffect(() => {
    const activeUid =
      isVerifiedSession && !isCloudAdmin ? (firebaseUser?.uid ?? null) : null;
    const cleanup = initOfflineOutboxAutoFlush(() => activeUid);
    if (activeUid) {
      void flushOfflineOutbox(activeUid);
    }
    return cleanup;
  }, [isVerifiedSession, isCloudAdmin, firebaseUser?.uid]);

  // Consume queued notification deep links (disable_notifications_guide opens immediately)
  useEffect(() => {
    if (!pendingDeepLink) return;

    if (pendingDeepLink.alertType === 'backup_switch') {
      if (typeof window !== 'undefined') {
        const win = window as Window & {
          __NITRO_PENDING_DEEP_LINK__?: NotificationDeepLinkPayload | null;
        };
        win.__NITRO_PENDING_DEEP_LINK__ = null;
        window.setTimeout(() => {
          window.dispatchEvent(new CustomEvent('nitro:open-backup-switch'));
        }, 120);
      }
      setPendingDeepLink(null);
      setForegroundPushNotice(null);
      setActiveRoute('home');
      return;
    }

    if (isDisableNotificationsGuideDeepLink(pendingDeepLink)) {
      if (typeof window !== 'undefined') {
        const win = window as Window & {
          __NITRO_PENDING_DEEP_LINK__?: NotificationDeepLinkPayload | null;
        };
        win.__NITRO_PENDING_DEEP_LINK__ = null;
      }
      setPendingDeepLink(null);
      setForegroundPushNotice(null);
      setDisableNotificationsGuideOpen(true);
      return;
    }

    const target = resolveNotificationDeepLinkTarget(pendingDeepLink);
    if (target?.openQuickLogin) {
      if (typeof window !== 'undefined') {
        const win = window as Window & {
          __NITRO_PENDING_DEEP_LINK__?: NotificationDeepLinkPayload | null;
        };
        win.__NITRO_PENDING_DEEP_LINK__ = null;
      }
      setPendingDeepLink(null);
      setForegroundPushNotice(null);
      setShowPermissionsModal(false);
      setPendingQuickLoginReason(target.quickLoginReason ?? 'quota_exhausted');
      setActiveRoute('home');
      return;
    }

    if (target?.openPortalLogin) {
      if (typeof window !== 'undefined') {
        const win = window as Window & {
          __NITRO_PENDING_DEEP_LINK__?: NotificationDeepLinkPayload | null;
        };
        win.__NITRO_PENDING_DEEP_LINK__ = null;
      }
      setPendingDeepLink(null);
      setForegroundPushNotice(null);
      setSideDrawerOpen(false);
      setQrModalOpen(false);
      setShowPermissionsModal(false);
      setPendingPortalLoginRedirect(true);
      setActiveRoute('home');
      return;
    }

    if (target?.openConnectionStatus) {
      if (typeof window !== 'undefined') {
        const win = window as Window & {
          __NITRO_PENDING_DEEP_LINK__?: NotificationDeepLinkPayload | null;
        };
        win.__NITRO_PENDING_DEEP_LINK__ = null;
      }
      setPendingDeepLink(null);
      setForegroundPushNotice(null);
      setSideDrawerOpen(false);
      setQrModalOpen(false);
      setShowPermissionsModal(false);
      setPendingConnectionStatusRedirect(true);
      setActiveRoute('home');
      return;
    }

    if (!isVerifiedSession || needsGoogleProfileCompletion) return;

    if (typeof window !== 'undefined') {
      const win = window as Window & {
        __NITRO_PENDING_DEEP_LINK__?: NotificationDeepLinkPayload | null;
      };
      win.__NITRO_PENDING_DEEP_LINK__ = null;
    }
    setPendingDeepLink(null);
    if (!target) return;

    if (target.openDisableNotificationsGuide) {
      setForegroundPushNotice(null);
      setDisableNotificationsGuideOpen(true);
      return;
    }

    const authorized = resolveAuthorizedPortalRoute(
      target.portalRoute,
      isCloudAdmin,
      isVerifiedSession
    );
    if (authorized === 'usage-analytics') {
      setConsumptionSubTab(target.consumptionSubTab ?? 'apps');
      setConsumptionSubTabSignal((n) => n + 1);
      setHighlightedAppPackage(target.highlightPackageName ?? null);
    }
    setActiveRoute(authorized);
  }, [
    pendingDeepLink,
    isVerifiedSession,
    isCloudAdmin,
    needsGoogleProfileCompletion,
  ]);

  const [sessionVoucherSnapshot, setSessionVoucherSnapshot] = useState('');

  // 2. Role-Scoped IndexedDB Hydration & Live Hybrid Relay Domain
  const {
    dailyUsageRecords,
    setDailyUsageRecords,
    usedVouchers,
    setUsedVouchers,
    customerVoucherUsages,
    setCustomerVoucherUsages,
    voucherSessions,
    setVoucherSessions,
    gameWinners,
    setGameWinners,
    cloudPublicWinners,
    prizeInventory,
    setPrizeInventory,
    adminCustomers,
    setAdminCustomers,
    adminThreads,
    setAdminThreads,
    weeklyTopConsumerArchives,
    setWeeklyTopConsumerArchives,
    topConsumersLastUpdatedAtMillis,
    setTopConsumersLastUpdatedAtMillis,
    pendingSyncCount,
    setPendingSyncCount,
    localStoreHydrated,
    isSyncBusy,
    dbSizeSummary,
    dbSizeHistory,
    dbOpsLogs,
    relaySummary,
    activeResetEpoch,
    isDbControlBusy,
    setIsDbControlBusy,
    hydrateFromLocalStore,
    handleRefreshDbMetrics,
    triggerLiveHybridSync,
  } = useRoleScopedDataDomain({
    authState,
    firebaseUser,
    isVerifiedSession,
    isCloudAdmin,
    adminCheckResolvedUid,
    needsGoogleProfileCompletion,
    hasActiveUserProfile: Boolean(userProfile),
    activeVoucherCode: sessionVoucherSnapshot,
    onBriefNotice: showBriefNotice,
  });

  useCustomerWifiCapture({
    authState,
    uid: firebaseUser?.uid,
    isCloudAdmin,
  });

  useCustomerAppUsageSync({
    authState,
    uid: firebaseUser?.uid,
    isCloudAdmin,
  });

  // 3. Ads, Nitro Cards Governance & Customer Gift Box Domain
  const {
    adminAds,
    adStats,
    setAdStats,
    adAnalyticsPeriod,
    setAdAnalyticsPeriod,
    adAnalyticsSummary,
    activeOverlayAd,
    setActiveOverlayAd,
    overlaySessionId,
    activeWheelAd,
    wheelAdSessionId,
    wheelAdsConfigured,
    eligibleWheelAds,
    nextWheelAdPreview,
    dailyWheelLimitReached,
    setCheckedWheelVoucher,
    setActiveCardVoucherHash,
    remoteWheelGovernance,
    setRemoteWheelGovernance,
    effectiveWheelGovernance,
    customerMyPrizes,
    setCustomerMyPrizes,
    giftBoxModalOpen,
    setGiftBoxModalOpen,
    isRefreshingGiftBox,
    refreshCustomerGiftBox,
    stableCloseWheelAd,
    stableOpenGiftBox,
    handleSoftDeleteCustomerGift,
    handleRequestNextWheelAd,
  } = useAdsAndRewardsDomain({
    firebaseUser,
    isVerifiedSession,
    isCloudAdmin,
    localActorUid,
    localStoreHydrated,
    activeRoute,
    sessionUsername: sessionVoucherSnapshot,
    configPackages: config.packages,
    prizeInventory,
    usedVouchers,
    onBriefNotice: showBriefNotice,
  });

  // 4. Hotspot Voucher Session, Gateway Polling & Alert Engine Domain
  const {
    screen,
    setScreen,
    cardInput,
    setCardInput,
    setCardTouched,
    isShaking,
    selectedSpeedValue,
    setSelectedSpeedValue,
    blockGoogleUpdates,
    setBlockGoogleUpdates,
    savedCards,
    session,
    popup,
    setPopup,
    blockRemainingMs,
    isConnecting,
    isQuickLoginConnecting,
    quickLoginOpen,
    openQuickLoginFromNotification,
    handleCloseQuickLogin,
    isRefreshingTelemetry,
    alertSettings,
    hudToasts,
    captivePortalState,
    openPortalLoginScreen,
    openConnectionStatusScreen,
    handleRecheckCaptivePortalValidation,
    handleCancelCaptivePortalSession,
    sessionSpeedObj,
    realDailyMbSeries,
    cardValidation,
    showCardError,
    showCardSuccess,
    handleDismissHudToast,
    handleClearAllHudToasts,
    handleHudToastAction,
    handleUpdateAlertSettings,
    handleCardChange,
    handleLoginSubmit,
    handleQuickLoginSubmit,
    handleVoucherLogout,
    handleForceVoucherLogoutByOwner,
    activeSessionId,
    rejectedVoucherNotice,
    setRejectedVoucherNotice,
    handleRemoveSavedCard,
    handleSwitchSessionSpeed,
    handleToggleSessionDataSaver,
    isSwitchingSpeedOrUpdates,
    handleQrVoucherDetected,
    handleRefreshUsageAnalytics,
    isSinkingToConnected,
    freshLoginWelcome,
    lastStatusInfo,
  } = useHotspotSessionDomain({
    config,
    firebaseUser,
    userProfile,
    setUserProfile,
    isVerifiedSession,
    isCloudAdmin,
    localActorUid,
    dailyUsageRecords,
    setDailyUsageRecords,
    usedVouchers,
    setUsedVouchers,
    voucherSessions,
    setVoucherSessions,
    customerVoucherUsages,
    setCustomerVoucherUsages,
    adminCustomers,
    setAdminCustomers,
    setPendingSyncCount,
    setActiveCardVoucherHash,
    setActiveRoute,
    hydrateFromLocalStore,
    onBriefNotice: showBriefNotice,
    isNetworkLocked: sectionLock.isLocked,
  });

  const {
    welcomeUiPhase,
    welcomeWasFreshEntrance,
    resolvedWelcomePackage,
  } = usePostLoginWelcomeFlow({
    session,
    freshLoginWelcome,
    statusInfo: lastStatusInfo,
    configPackages: config.packages,
    usedVouchers,
    savedCards,
  });

  const {
    ownedGuards,
    activeConnectedSessions,
    incidents: multiUseIncidents,
    blocks: multiUseBlocks,
    allowedActorKeys,
    archivedRejectedNotices,
    supportInboxNotices,
    activeMultiUseAlert,
    isActionBusy: isMultiUseBusy,
    handleOwnerAlertAction,
    handleActionOnLoggedIncident,
    handleToggleBlock,
    archiveRejectedReportToPhone,
    removeArchivedRejectedNotice,
    markNoticeAsRead,
    dismissNotice,
    dismissAllNotices,
  } = useMultiUseProtection({
    actorUid: localActorUid,
    actorName: resolvedAccountName || 'مشترك نيترو',
    isVerifiedSession,
    activeVoucherCode: session.username || '',
    activeSessionId,
    isVoucherLoggedIn: session.loggedIn,
    onForceVoucherLogoutByOwner: handleForceVoucherLogoutByOwner,
    onBriefNotice: showBriefNotice,
  });

  useEffect(() => {
    setSessionVoucherSnapshot(session.username || '');
  }, [session.username]);

  useEffect(() => {
    if (!pendingQuickLoginReason) return;
    openQuickLoginFromNotification(pendingQuickLoginReason);
    setPendingQuickLoginReason(null);
    setActiveRoute('home');
  }, [pendingQuickLoginReason, openQuickLoginFromNotification]);

  useEffect(() => {
    if (!pendingPortalLoginRedirect) return;
    openPortalLoginScreen();
    setPendingPortalLoginRedirect(false);
  }, [pendingPortalLoginRedirect, openPortalLoginScreen]);

  useEffect(() => {
    if (!pendingConnectionStatusRedirect) return;
    openConnectionStatusScreen();
    setPendingConnectionStatusRedirect(false);
  }, [pendingConnectionStatusRedirect, openConnectionStatusScreen]);

  const activeQuickLoginSpeedLabel = useMemo(() => {
    const found = config.speedOptions.find(
      (opt) => opt.value === selectedSpeedValue
    );
    return found?.name || selectedSpeedValue || undefined;
  }, [config.speedOptions, selectedSpeedValue]);

  const handleSilentAutoRefreshUsage = useCallback(() => {
    if (sectionLock.isLocked) return;
    void handleRefreshUsageAnalytics({ silent: true });
  }, [handleRefreshUsageAnalytics, sectionLock.isLocked]);

  useEffect(() => {
    if (session.loggedIn) {
      setFallbackSessionStartMillis((prev) => prev ?? Date.now());
    } else {
      setFallbackSessionStartMillis(null);
    }
  }, [session.loggedIn]);

  // Restore user's previously preferred speed tier automatically on mount & after remote speeds sync
  const speedRestoredRef = useRef(false);
  useEffect(() => {
    if (speedRestoredRef.current) return;
    const savedPref = loadPreferredSpeedValue();
    if (!savedPref) {
      speedRestoredRef.current = true;
      return;
    }
    if (
      config.speedOptions.some((opt) => opt.visible && opt.value === savedPref)
    ) {
      setSelectedSpeedValue(savedPref);
      speedRestoredRef.current = true;
    } else if (portalContentOverride) {
      speedRestoredRef.current = true;
    }
  }, [config.speedOptions, portalContentOverride, setSelectedSpeedValue]);

  const handleSelectPreferredSpeed = useCallback(
    (nextSpeedValue: string) => {
      if (sectionLock.isLocked) {
        AndroidBridge.haptic('error');
        showBriefNotice('أنت غير متصل بشبكة نيترو — تم قفل اختيار السرعة مؤقتاً.');
        return;
      }
      speedRestoredRef.current = true;
      setSelectedSpeedValue(nextSpeedValue);
      savePreferredSpeedValue(nextSpeedValue);
    },
    [sectionLock.isLocked, setSelectedSpeedValue, showBriefNotice]
  );

  // 5. Weekly Rewards & Admin Hub Section Alerts Domain
  const {
    adminSection,
    adminHubViewMode,
    setAdminHubViewMode,
    pinnedAdminSections,
    sectionUnseenCounts,
    notificationLog,
    activeScreenNotification,
    weeklyWinnerShowcase,
    setWeeklyWinnerShowcase,
    weeklyRewardConfig,
    setWeeklyRewardConfig,
    weeklyCompetitionReset,
    setWeeklyCompetitionReset,
    weeklyPrizeCodes,
    adminWeeklyDeliveries,
    userWeeklyDeliveries,
    setUserWeeklyDeliveries,
    dismissScreenNotification,
    openAdminSectionAndClear,
    handleMarkNotificationRead,
    handleMarkAllNotificationsRead,
    handleResetAdminNotifications,
    handleTogglePinAdminSection,
  } = useWeeklyRewardsDomain({
    firebaseUser,
    userProfile,
    isVerifiedSession,
    isCloudAdmin,
    localStoreHydrated,
    activeRoute,
    setActiveRoute,
    adminCustomers,
    customerVoucherUsages,
    gameWinners,
    prizeInventory,
    adminThreads,
    setAdminThreads,
    adminAds,
    wheelUpdatedAtMillis: remoteWheelGovernance?.updatedAtMillis ?? 0,
    dropdownUpdatedAtMillis: portalContentOverride?.updatedAtMillis ?? 0,
    dbOpsLogs,
    pendingSyncCount,
    weeklyTopConsumerArchives,
    setWeeklyTopConsumerArchives,
    setTopConsumersLastUpdatedAtMillis,
    onRefreshDbMetrics: handleRefreshDbMetrics,
    onBriefNotice: showBriefNotice,
  });

  const cloudSliderImages = useMemo(
    () => filterAvailableSliderImages(portalMedia.sliderImages),
    [portalMedia.sliderImages]
  );

  // Strict Route Guard
  useEffect(() => {
    if (!isVerifiedSession) {
      setSideDrawerOpen(false);
    }
    if (needsGoogleProfileCompletion && activeRoute !== 'profile') {
      setActiveRoute('profile');
      return;
    }
    if (activeRoute === 'voucher-vault') {
      setActiveRoute(isVerifiedSession ? 'usage-analytics' : 'home');
      return;
    }
    const authorized = resolveAuthorizedPortalRoute(
      activeRoute,
      isCloudAdmin,
      isVerifiedSession
    );
    if (authorized !== activeRoute) {
      setActiveRoute(authorized);
    }
  }, [activeRoute, isCloudAdmin, isVerifiedSession, needsGoogleProfileCompletion]);

  // Native Android/iOS Push Notifications (FCM): permission, high_importance_channel,
  // foreground alert banner, and background/killed tap routing (safe no-op on Web).
  const [foregroundPushNotice, setForegroundPushNotice] =
    useState<ForegroundPushMessage | null>(null);
  const [disableNotificationsGuideOpen, setDisableNotificationsGuideOpen] =
    useState(false);
  const [notificationSnoozeUntil, setNotificationSnoozeUntil] = useState<number>(() =>
    AndroidBridge.getNotificationSnoozeUntilMillis()
  );
  const [activeBroadcastTicker, setActiveBroadcastTicker] =
    useState<ActiveBroadcastBannerRecord | null>(null);
  const [dismissedBroadcastId, setDismissedBroadcastId] = useState<string>(() => {
    try {
      return window.localStorage.getItem('nitro_dismissed_broadcast_id_v1') || '';
    } catch {
      return '';
    }
  });
  const [showPermissionsModal, setShowPermissionsModal] = useState<boolean>(() =>
    shouldAutoShowFirstLaunchPermissions({
      status: AndroidBridge.getPermissionsStatus(),
      isNativeAndroid: AndroidBridge.isNativeAndroid(),
    })
  );

  const handleSnoozeNotifications12h = useCallback(() => {
    AndroidBridge.haptic('medium');
    const untilMillis = AndroidBridge.snoozeNotificationsForHours(
      NOTIFICATION_SNOOZE_HOURS
    );
    setNotificationSnoozeUntil(untilMillis);
    setForegroundPushNotice(null);
    handleClearAllHudToasts();
    showBriefNotice(NOTIFICATION_SNOOZE_CONFIRMATION_AR);
  }, [handleClearAllHudToasts, showBriefNotice]);

  const handleResumeNotifications = useCallback(() => {
    AndroidBridge.haptic('success');
    AndroidBridge.clearNotificationSnooze();
    setNotificationSnoozeUntil(0);
    showBriefNotice('تم إعادة تفعيل إشعارات شبكة نيترو فوراً.');
  }, [showBriefNotice]);

  const handleOpenDisableNotificationsGuide = useCallback(() => {
    AndroidBridge.haptic('light');
    setForegroundPushNotice(null);
    setDisableNotificationsGuideOpen(true);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncFromBridge = () => {
      setNotificationSnoozeUntil(AndroidBridge.getNotificationSnoozeUntilMillis());
    };
    const onSnoozeChanged = (event: Event) => {
      const detail = (
        event as CustomEvent<{ snoozeUntilMillis?: number } | undefined>
      ).detail;
      const explicit = normalizeSnoozeUntilMillis(detail?.snoozeUntilMillis);
      if (detail && 'snoozeUntilMillis' in detail) {
        setNotificationSnoozeUntil(explicit > Date.now() ? explicit : 0);
        if (explicit > Date.now()) {
          setForegroundPushNotice(null);
          handleClearAllHudToasts();
        }
        return;
      }
      syncFromBridge();
    };
    window.addEventListener(NOTIFICATION_SNOOZE_EVENT_NAME, onSnoozeChanged);
    window.addEventListener('focus', syncFromBridge);
    window.addEventListener('nitro:app-resume', syncFromBridge);
    return () => {
      window.removeEventListener(NOTIFICATION_SNOOZE_EVENT_NAME, onSnoozeChanged);
      window.removeEventListener('focus', syncFromBridge);
      window.removeEventListener('nitro:app-resume', syncFromBridge);
    };
  }, [handleClearAllHudToasts]);

  useEffect(() => {
    if (!isNotificationsSnoozed(notificationSnoozeUntil)) return;
    const remainingMs = Math.max(1000, notificationSnoozeUntil - Date.now() + 250);
    // Cap timeout to 24h safe browser timer limit
    const timer = setTimeout(() => {
      setNotificationSnoozeUntil(AndroidBridge.getNotificationSnoozeUntilMillis());
    }, Math.min(remainingMs, 86_400_000));
    return () => clearTimeout(timer);
  }, [notificationSnoozeUntil]);

  const evaluateMandatoryPostSignupGate = useCallback(
    (explicitUid?: string) => {
      const targetUid = (explicitUid ?? firebaseUser?.uid ?? '').trim();
      if (!targetUid || isCloudAdmin) {
        setMandatoryPostSignupPermissions(false);
        return false;
      }
      const permStatus = AndroidBridge.getPermissionsStatus();
      const shouldEnforce = shouldEnforceMandatoryPostSignupPermissions({
        uid: targetUid,
        isCloudAdmin,
        hasNativeAndroidBridge: AndroidBridge.hasNativeInterface(),
        status: permStatus,
      });
      if (shouldEnforce) {
        setMandatoryPostSignupPermissions(true);
        setShowPermissionsModal(true);
        return true;
      }
      if (
        permStatus.supported &&
        hasMandatoryPostSignupPermissionsGranted(permStatus)
      ) {
        markPostSignupPermissionsCompleted(targetUid);
      }
      setMandatoryPostSignupPermissions(false);
      return false;
    },
    [firebaseUser?.uid, isCloudAdmin]
  );

  useEffect(() => {
    evaluateMandatoryPostSignupGate();

    const onRefresh = () => {
      evaluateMandatoryPostSignupGate();
    };
    const onVis = () => {
      if (document.visibilityState === 'visible') {
        evaluateMandatoryPostSignupGate();
      }
    };
    window.addEventListener('nitro:permissions-updated', onRefresh);
    window.addEventListener('focus', onRefresh);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.removeEventListener('nitro:permissions-updated', onRefresh);
      window.removeEventListener('focus', onRefresh);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [evaluateMandatoryPostSignupGate]);

  useEffect(() => {
    void initializePushNotifications({
      isAdmin: isCloudAdmin,
      uid: firebaseUser?.uid ?? null,
    });
  }, []);

  useEffect(() => {
    const unsubBroadcast = subscribeActiveBroadcastBanner((banner) => {
      setActiveBroadcastTicker(banner);
      if (banner && isBroadcastAlertActive(banner)) {
        // Trigger native Android system notification (deduplicated natively by broadcast ID)
        AndroidBridge.showBroadcastNotification(
          banner.id,
          banner.title,
          banner.body,
          banner.targetRoute
        );
      }
    });
    return () => {
      unsubBroadcast();
    };
  }, []);

  useEffect(() => {
    void syncRegisteredDeviceTokenRole({
      isAdmin: isCloudAdmin,
      uid: firebaseUser?.uid ?? null,
    });
  }, [isCloudAdmin, firebaseUser?.uid]);

  useEffect(() => {
    let dismissTimer: ReturnType<typeof setTimeout> | null = null;
    const unsubForeground = subscribeForegroundPushMessages((message) => {
      if (AndroidBridge.isNotificationsSnoozed()) {
        return;
      }
      setForegroundPushNotice(message);
      AndroidBridge.haptic('medium');
      if (dismissTimer) clearTimeout(dismissTimer);
      dismissTimer = setTimeout(() => {
        setForegroundPushNotice((prev) => (prev?.id === message.id ? null : prev));
      }, 10500);
    });

    const unsubAction = subscribePushActionNavigation((destination) => {
      if (destination.route === 'admin' && isCloudAdmin) {
        setActiveRoute('admin');
        if (destination.adminSection) {
          openAdminSectionAndClear(destination.adminSection);
        }
        return;
      }
      if (destination.route === 'app-usage') {
        setConsumptionSubTab('apps');
        setConsumptionSubTabSignal((n) => n + 1);
        setActiveRoute(
          resolveAuthorizedPortalRoute(
            'usage-analytics',
            isCloudAdmin,
            isVerifiedSession
          )
        );
        return;
      }
      const authorized = resolveAuthorizedPortalRoute(
        destination.route,
        isCloudAdmin,
        isVerifiedSession
      );
      setActiveRoute(authorized);
    });

    return () => {
      if (dismissTimer) clearTimeout(dismissTimer);
      unsubForeground();
      unsubAction();
    };
  }, [isCloudAdmin, isVerifiedSession, openAdminSectionAndClear]);

  // Subscriber-scoped support chat read watermark
  const [supportChatLastReadMillis, setSupportChatLastReadMillis] = useState<number>(() => {
    try {
      const raw = window.localStorage.getItem(
        `nitro_support_last_read_${localActorUid}`
      );
      return raw ? Math.max(0, Number(raw) || 0) : 0;
    } catch {
      return 0;
    }
  });

  const subscriberChatMessages = useMemo(() => {
    const thread = adminThreads.find((t) => t.uid === localActorUid);
    return thread?.messages ?? [];
  }, [adminThreads, localActorUid]);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(
        `nitro_support_last_read_${localActorUid}`
      );
      setSupportChatLastReadMillis(raw ? Math.max(0, Number(raw) || 0) : 0);
    } catch {
      setSupportChatLastReadMillis(0);
    }
  }, [localActorUid]);

  useEffect(() => {
    if (activeRoute !== 'chat') return;
    const latestMsgMillis = subscriberChatMessages.reduce(
      (max, m) => Math.max(max, m.timestampMillis || 0),
      0
    );
    const nextReadMillis = Math.max(Date.now(), latestMsgMillis);
    setSupportChatLastReadMillis((prev) => {
      const resolved = Math.max(prev, nextReadMillis);
      try {
        window.localStorage.setItem(
          `nitro_support_last_read_${localActorUid}`,
          String(resolved)
        );
      } catch {
        // Ignore storage errors
      }
      return resolved;
    });
    AndroidBridge.clearSupportNotifications();
    setForegroundPushNotice((prev) => {
      if (!prev) return prev;
      const dest = resolvePushActionDestination(prev.data, isCloudAdmin);
      return dest.route === 'chat' ? null : prev;
    });
  }, [activeRoute, subscriberChatMessages, localActorUid, isCloudAdmin]);

  // Customer phone notifications for newly arrived NITRO system messages and MT support replies
  const customerNotifiedSupportIdsRef = useRef<Set<string>>(new Set());
  const customerNotifiedUidRef = useRef<string>('');
  const customerSupportBaselineReadyRef = useRef<boolean>(false);

  useEffect(() => {
    const cleanUid = (localActorUid || '').trim();
    if (!cleanUid || !isVerifiedSession || isCloudAdmin) {
      customerNotifiedUidRef.current = '';
      customerNotifiedSupportIdsRef.current = new Set();
      customerSupportBaselineReadyRef.current = false;
      return;
    }

    if (customerNotifiedUidRef.current !== cleanUid) {
      customerNotifiedUidRef.current = cleanUid;
      customerNotifiedSupportIdsRef.current =
        loadPersistedNotifiedSupportIds(cleanUid);
      customerSupportBaselineReadyRef.current = false;
    }

    if (!localStoreHydrated) return;

    const isChatActivelyVisible =
      activeRoute === 'chat' &&
      (typeof document === 'undefined' ||
        document.visibilityState === 'visible');

    const selection = selectCustomerSupportNotificationsToDispatch({
      isVerifiedCustomer: isVerifiedSession && !isCloudAdmin,
      isChatActivelyVisible,
      hasHydratedBaseline: customerSupportBaselineReadyRef.current,
      chatMessages: subscriberChatMessages,
      supportInboxNotices,
      lastReadMillis: supportChatLastReadMillis,
      alreadyNotifiedIds: customerNotifiedSupportIdsRef.current,
      supportAdminName: effectiveAdminDisplayName,
    });

    let idsChanged = false;
    for (const id of selection.allCandidateIds) {
      if (!customerNotifiedSupportIdsRef.current.has(id)) {
        customerNotifiedSupportIdsRef.current.add(id);
        idsChanged = true;
      }
    }
    if (idsChanged) {
      persistNotifiedSupportIds(cleanUid, customerNotifiedSupportIdsRef.current);
    }

    if (!customerSupportBaselineReadyRef.current) {
      customerSupportBaselineReadyRef.current = true;
    }

    if (selection.toNotify.length === 0) return;
    if (AndroidBridge.isNotificationsSnoozed()) return;

    let lastNotified = selection.toNotify[selection.toNotify.length - 1];
    for (const item of selection.toNotify) {
      AndroidBridge.showSupportMessageNotification(
        item.id,
        item.title,
        item.body,
        item.actorName
      );
      lastNotified = item;
    }

    AndroidBridge.haptic('medium');
    const bannerId = `support_live_${lastNotified.id}`;
    setForegroundPushNotice({
      id: bannerId,
      title: lastNotified.title,
      body: lastNotified.body,
      receivedAtMillis: Date.now(),
      data: {
        type: 'support_message',
        route: 'chat',
        messageId: lastNotified.id,
        messageKind: lastNotified.kind,
      },
    });
  }, [
    localActorUid,
    isVerifiedSession,
    isCloudAdmin,
    localStoreHydrated,
    activeRoute,
    subscriberChatMessages,
    supportInboxNotices,
    supportChatLastReadMillis,
    effectiveAdminDisplayName,
  ]);

  useEffect(() => {
    const id = foregroundPushNotice?.id;
    if (!id || !id.startsWith('support_live_')) return;
    const timer = window.setTimeout(() => {
      setForegroundPushNotice((prev) => (prev?.id === id ? null : prev));
    }, 10500);
    return () => window.clearTimeout(timer);
  }, [foregroundPushNotice?.id]);

  // Track visited routes for phone hardware/gesture Back navigation
  const routeHistoryRef = useRef<PortalSubRoute[]>([]);
  const prevRouteRef = useRef<PortalSubRoute>(activeRoute);
  const isPoppingRouteRef = useRef(false);

  useEffect(() => {
    const prev = prevRouteRef.current;
    if (prev !== activeRoute) {
      if (isPoppingRouteRef.current) {
        isPoppingRouteRef.current = false;
      } else if (activeRoute === 'home') {
        routeHistoryRef.current = [];
      } else {
        const stack = routeHistoryRef.current;
        if (stack[stack.length - 1] !== prev) {
          stack.push(prev);
          if (stack.length > 20) {
            stack.shift();
          }
        }
      }
      prevRouteRef.current = activeRoute;
    }
  }, [activeRoute]);

  useHardwareBackHandler(
    qrModalOpen,
    () => {
      setQrModalOpen(false);
    },
    BACK_PRIORITY_MODAL
  );

  useHardwareBackHandler(
    onboardingGuideOpen,
    () => {
      closeOnboardingGuide();
    },
    BACK_PRIORITY_MODAL
  );

  useHardwareBackHandler(
    Boolean(activeSheet),
    () => {
      setActiveSheet(null);
    },
    BACK_PRIORITY_MODAL
  );

  useHardwareBackHandler(
    sideDrawerOpen,
    () => {
      setSideDrawerOpen(false);
    },
    BACK_PRIORITY_MODAL
  );

  const preloadPortalTarget = useCallback((target: PreloadTargetId) => {
    switch (target) {
      case 'admin':
        void AdminDashboardView.preload();
        break;
      case 'consumption':
        void ConsumptionHubView.preload();
        break;
      case 'rewards':
        void RewardsHubView.preload();
        break;
      case 'more':
        void SubscriberMoreView.preload();
        break;
      case 'settings':
        void SubscriberSettingsView.preload();
        break;
      case 'chat':
        void SupportChatView.preload();
        break;
      case 'profile':
        void ProfileAuthView.preload();
        break;
      case 'luck-games':
        void LuckGamesView.preload();
        break;
      case 'voucher-protection':
        void VoucherProtectionPage.preload();
        break;
      default:
        break;
    }
  }, []);

  const handlePreloadBottomTab = useCallback(
    (tab: PortalBottomTab) => {
      if (tab === 'usage-analytics') {
        preloadPortalTarget('consumption');
      } else if (tab === 'rewards') {
        preloadPortalTarget('rewards');
      } else if (tab === 'chat') {
        preloadPortalTarget('chat');
      } else if (tab === 'more') {
        preloadPortalTarget('more');
      } else if (tab === 'settings') {
        preloadPortalTarget('settings');
      } else if (tab === 'profile') {
        preloadPortalTarget('profile');
      }
    },
    [preloadPortalTarget]
  );

  const handlePreloadAdminSection = useCallback((section: AdminTabSection) => {
    void AdminDashboardView.preload().then(() => {
      void import('./portal/AdminDashboardView')
        .then((m) => m.preloadAdminSectionChunk(section))
        .catch(() => undefined);
    });
  }, []);

  // Role-scoped idle background chunk warming after initial paint so first tap on any tab opens immediately
  useEffect(() => {
    const targets = getIdlePreloadTargets({
      isAuthenticated: isVerifiedSession,
      isAdmin: isCloudAdmin,
    });
    return scheduleIdlePrefetch(
      targets.map((target) => () => preloadPortalTarget(target)),
      { initialDelayMs: 400, stepDelayMs: 140 }
    );
  }, [isVerifiedSession, isCloudAdmin, preloadPortalTarget]);

  useHardwareBackHandler(
    activeRoute === 'admin' && adminHubViewMode === 'section',
    () => {
      setAdminHubViewMode('hub');
      scrollToTopInstant();
    },
    BACK_PRIORITY_SUBVIEW
  );

  useHardwareBackHandler(
    activeRoute !== 'home',
    () => {
      let target: PortalSubRoute = 'home';
      while (routeHistoryRef.current.length > 0) {
        const candidate = routeHistoryRef.current.pop();
        if (candidate && candidate !== activeRoute) {
          target = candidate;
          break;
        }
      }
      if (target === 'admin') {
        setAdminHubViewMode('hub');
      }
      isPoppingRouteRef.current = true;
      setActiveRoute(target);
      scrollToTopInstant();
    },
    BACK_PRIORITY_ROUTE
  );

  function handleSelectBottomTab(tab: PortalBottomTab) {
    if (tab === 'usage-analytics') {
      setConsumptionSubTabSignal((n) => n + 1);
    }
    if (tab === 'rewards') {
      setRewardsSubView('hub');
      setRewardsHubResetSignal((n) => n + 1);
    }
    setActiveRoute(tab);
    scrollToTopInstant();
  }

  const {
    rewardsSubView,
    setRewardsSubView,
    rewardsSubViewSignal,
    handleSelectBottomNavPopoverAction,
    bottomNavPopoverContext,
  } = useBottomNavPopoverActions({
    activeRoute,
    setActiveRoute,
    consumptionSubTab,
    setConsumptionSubTab,
    bumpConsumptionSubTabSignal: () => setConsumptionSubTabSignal((n) => n + 1),
    isConsumptionLocked: sectionLock.isLocked,
    isHotspotLoggedIn: session.loggedIn,
    isCloudAdmin,
    liveBroadcastUrl: config.moba ?? '',
    themeMode,
    isCheckingForUpdates: appUpdate.isCheckingManually,
    onShowNotice: showBriefNotice,
    onToggleThemeMode,
    onOpenPermissionsModal: () => setShowPermissionsModal(true),
    onCheckForUpdates: appUpdate.checkForUpdatesNow,
  });

  async function handleCurrentUserAttemptsChange(nextAttempts: number) {
    const clamped = Math.max(0, Math.min(1_000_000, Math.floor(nextAttempts)));
    // Authoritative balance changes (predictions, scratch cards, wheel, ad rewards) are already
    // persisted atomically in Firestore by their respective transactions; only sync local UI/cache state here.
    setUserProfile((prev) => {
      if (!prev || prev.remainingGameAttempts === clamped) return prev;
      return { ...prev, remainingGameAttempts: clamped };
    });
    const existing = adminCustomers.find((c) => c.uid === localActorUid);
    if (
      existing &&
      (existing.remainingAttempts !== clamped ||
        existing.totalAttempts < clamped)
    ) {
      const updated = await upsertLocalCustomer(
        {
          ...existing,
          remainingAttempts: clamped,
          totalAttempts: Math.max(existing.totalAttempts, clamped),
          syncStatus: 'PENDING_SYNC',
        },
        true
      );
      setAdminCustomers(updated);
    }
  }

  const handleCurrentUserAttemptsChangeRef = useRef(
    handleCurrentUserAttemptsChange
  );
  handleCurrentUserAttemptsChangeRef.current = handleCurrentUserAttemptsChange;
  const stableOnRemainingAttemptsChange = useCallback((n: number) => {
    void handleCurrentUserAttemptsChangeRef.current(n);
  }, []);

  function handleAdRewardClaimed(result: AdRewardClaimResult) {
    if (!result.claimed) return;
    void handleCurrentUserAttemptsChange(result.nextRemainingAttempts);
    showBriefNotice(result.messageAr);
  }

  // Extracted Admin Mutations (lazy-loads heavy Admin cloud services on demand)
  const {
    handleUpdateAdminCustomer,
    handleDisableAdminCustomer,
    handlePermanentDeleteAdminCustomer,
    handleDeleteWheelWinners,
    handleUpdateWinnerDeliveryStatus,
    handleRevealPrizeCodeForAdmin,
    handleBulkAddPrizes,
    handleUpdatePrizeStatus,
    handleDeletePrizes,
    handleOpenCustomerChat,
  } = usePortalAdminMutationHandlers({
    firebaseUser,
    isCloudAdmin,
    adminCustomers,
    prizeInventory,
    setAdminCustomers,
    setAdminThreads,
    setGameWinners,
    setPrizeInventory,
    setCustomerVoucherUsages,
    setWeeklyTopConsumerArchives,
    setWeeklyWinnerShowcase,
    setPendingSyncCount,
    setUserProfile,
    onAdminDisplayNameChanged: setSupportAdminDisplayName,
    setAdminChatTarget,
    openAdminSectionAndClear,
    hydrateFromLocalStore,
    handleRefreshDbMetrics,
    showBriefNotice,
  });

  const {
    handleSelectAdminThread,
    handleUpdateThreadStatus,
    handleSetSupportThreadHidden,
    handleSendAdminReply,
    handleSendSupportMessage,
    handleRetrySupportMessage,
  } = usePortalSupportActions({
    firebaseUser,
    isCloudAdmin,
    isVerifiedSession,
    localActorUid,
    resolvedAccountName,
    adminDisplayName: effectiveAdminDisplayName,
    userProfile,
    setAdminThreads,
    setPendingSyncCount,
    setIsChatSending,
    showBriefNotice,
  });

  const adminRouteHandlers = usePortalAdminRouteHandlers({
    firebaseUser,
    isCloudAdmin,
    activeVoucherUsername: session.username || '',
    initialConfig,
    adminCustomers,
    customerVoucherUsages,
    weeklyTopConsumerArchives,
    weeklyWinnerShowcase,
    weeklyRewardConfig,
    weeklyCompetitionReset,
    weeklyPrizeCodes,
    adminWeeklyDeliveries,
    setIsDbControlBusy,
    setRemoteWheelGovernance,
    setPortalContentOverride,
    setWeeklyWinnerShowcase,
    setWeeklyRewardConfig,
    setWeeklyCompetitionReset,
    setWeeklyTopConsumerArchives,
    setTopConsumersLastUpdatedAtMillis,
    setAdminThreads,
    hydrateFromLocalStore,
    handleRefreshDbMetrics,
    triggerLiveHybridSync,
    onUpdateConfig,
    showBriefNotice,
  });

  async function handleUpdateAccountProfile(params: {
    fullName: string;
    phone: string;
    avatarData: string;
  }) {
    if (!firebaseUser) {
      return {
        ok: false as const,
        error: 'يجب تسجيل الدخول أولاً لتعديل الحساب.',
      };
    }
    const prevProfileName = userProfile?.fullName || resolvedAccountName || '';
    const res = await updateUserProfileDetails({
      uid: firebaseUser.uid,
      fullName: params.fullName,
      phone: params.phone,
      avatarData: params.avatarData,
    });
    if (res.ok) {
      setUserProfile((prev) =>
        prev ? { ...prev, fullName: res.fullName, phone: res.phone, avatarData: res.avatarData } : prev
      );
      if (isCloudAdmin) {
        setSupportAdminDisplayName(normalizeSupportAdminDisplayName(res.fullName));
      }
      const existingCust = adminCustomers.find((c) => c.uid === firebaseUser.uid);
      if (existingCust) {
        setAdminCustomers(
          await upsertLocalCustomer({ ...existingCust, fullName: res.fullName, phone: res.phone, avatarData: res.avatarData }, true)
        );
      }
      await syncPortalStateAfterCustomerRename({
        uid: firebaseUser.uid,
        fullName: res.fullName,
        prevName: prevProfileName,
        phone: res.phone,
        avatarData: res.avatarData,
        setAdminThreads,
        setGameWinners,
        setPrizeInventory,
        setCustomerVoucherUsages,
        setWeeklyTopConsumerArchives,
        setWeeklyWinnerShowcase,
        skipLocalShowcaseUpdate: !isCloudAdmin,
      });
    }
    return res;
  }

  const publicWinnersList = useMemo(
    () =>
      resolvePortalPublicWinnersList({
        cloudPublicWinners,
        gameWinners,
        customers: adminCustomers,
        currentUserUid: firebaseUser?.uid,
        currentUserName: resolvedAccountName,
      }),
    [cloudPublicWinners, gameWinners, adminCustomers, firebaseUser?.uid, resolvedAccountName]
  );

  useEffect(() => {
    if (!popup.open) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        setPopup((p) => ({ ...p, open: false }));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [popup.open, setPopup]);

  const handleUseGiftCodeForLogin = useCallback(
    (rawCode: string) => {
      const cleaned = rawCode.trim();
      if (!cleaned) return;
      AndroidBridge.haptic('medium');
      setGiftBoxModalOpen(false);
      setCardInput(cleaned);
      setCardTouched(true);
      setActiveRoute('home');
      setScreen('login');
      scrollToTopInstant();
      showBriefNotice('تم إدخال كود الجائزة في خانة الكرت — اضغط دخول للاتصال.');
    },
    [setGiftBoxModalOpen, setCardInput, setCardTouched, setActiveRoute, setScreen, showBriefNotice]
  );

  const isNoirProtectedActive = isProtectedNoirRoute(activeRoute);

  const resolvedAmbientMood = useMemo(
    () =>
      resolveAmbientMood({
        activeRoute,
        isConnected: screen === 'status' && session.loggedIn,
        isBlocked: screen === 'block',
        hasActiveError: popup.open && popup.isError,
      }),
    [activeRoute, screen, session.loggedIn, popup.open, popup.isError]
  );

  useEffect(() => {
    onAmbientMoodChange?.(resolvedAmbientMood);
  }, [onAmbientMoodChange, resolvedAmbientMood]);

  const isAnyOverlayOpen = Boolean(
    popup.open ||
      qrModalOpen ||
      sideDrawerOpen ||
      onboardingGuideOpen ||
      activeSheet ||
      giftBoxModalOpen ||
      rejectedVoucherNotice ||
      activeMultiUseAlert ||
      diagnosticsModalOpen ||
      activeOverlayAd
  );

  return (
    <div
      data-noir-scope={isNoirProtectedActive ? undefined : 'true'}
      className={`relative w-full min-h-screen flex flex-col ${
        isNoirProtectedActive ? '' : 'nn-stage'
      }`}
    >
      {(activeRoute === 'games' || activeRoute === 'rewards') && (
        <NeonParticleField themeMode={themeMode} />
      )}

      {popup.open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="تنبيه النظام"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 dark:bg-[#050712]/82 nitro-safe-modal backdrop-blur-md"
          onClick={(ev) => {
            if (ev.target === ev.currentTarget) {
              setPopup((p) => ({ ...p, open: false }));
            }
          }}
        >
          <motion.div
            variants={SHEET_PANEL_VARIANTS}
            initial="initial"
            animate="animate"
            className="relative w-full max-w-xs rounded-[24px] nn-modal-surface hud-glass-panel p-5 text-center overflow-hidden space-y-4"
          >
            <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-200/75 dark:border-white/[0.08]">
              <span className="text-xs font-extrabold text-slate-600 dark:text-slate-300">
                تنبيه النظام
              </span>
              <button
                type="button"
                aria-label="إغلاق التنبيه"
                onClick={() => setPopup((p) => ({ ...p, open: false }))}
                className="w-9 h-9 rounded-xl nn-header-chip flex items-center justify-center text-slate-700 dark:text-[#C4B5FD] hover:text-rose-600 dark:hover:text-white cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-[15px] font-bold text-slate-900 dark:text-slate-100 leading-relaxed px-1">
              {popup.message}
            </p>
            {popup.isError && (() => {
              const smsUrl = `sms:${config.smsErrorNumber}?body=${encodeURIComponent(
                `${popup.message} ----- رقم الكرت ${cardInput || session.username}`
              )}`;
              return (
                <a
                  href={smsUrl}
                  onClick={(e) => {
                    if (AndroidBridge.hasNativeInterface()) {
                      e.preventDefault();
                      AndroidBridge.openExternalUrl(smsUrl);
                    }
                  }}
                  className="w-full min-h-[46px] inline-flex items-center justify-center px-5 py-2.5 rounded-xl hud-cta-primary text-sm font-bold shadow-[0_6px_16px_-6px_rgba(109,40,217,0.42)]"
                >
                  إرسال الخطأ للدعم
                </a>
              );
            })()}
          </motion.div>
        </div>
      )}

      <HudToastStack
        toasts={isNotificationsSnoozed(notificationSnoozeUntil) ? [] : hudToasts}
        onDismiss={handleDismissHudToast}
        onActionClick={handleHudToastAction}
        onSnooze12h={handleSnoozeNotifications12h}
        onOpenDisableGuide={handleOpenDisableNotificationsGuide}
        quickLoginOpen={quickLoginOpen}
        activeSpeedLabel={activeQuickLoginSpeedLabel}
        isQuickLoginConnecting={isQuickLoginConnecting}
        onQuickLoginSubmit={handleQuickLoginSubmit}
        onCloseQuickLogin={handleCloseQuickLogin}
      />

      {disableNotificationsGuideOpen && (
        <Suspense fallback={null}>
          <DisableNotificationsGuideModal
            open={disableNotificationsGuideOpen}
            onClose={() => setDisableNotificationsGuideOpen(false)}
            onSnooze12h={handleSnoozeNotifications12h}
          />
        </Suspense>
      )}

      {(showPermissionsModal || mandatoryPostSignupPermissions) && (
        <Suspense fallback={null}>
          <FirstLaunchPermissionsModal
            open={showPermissionsModal || mandatoryPostSignupPermissions}
            mandatoryPostSignup={mandatoryPostSignupPermissions}
            onMandatoryCompleted={() => {
              if (firebaseUser?.uid) {
                markPostSignupPermissionsCompleted(firebaseUser.uid);
              }
              setMandatoryPostSignupPermissions(false);
            }}
            onClose={() => {
              setShowPermissionsModal(false);
              setMandatoryPostSignupPermissions(false);
            }}
          />
        </Suspense>
      )}

      {isCloudAdmin && isVerifiedSession && activeScreenNotification && (
        <Suspense fallback={null}>
          <AdminSectionNotificationBanner
            notification={activeScreenNotification}
            onOpenSection={openAdminSectionAndClear}
            onDismiss={dismissScreenNotification}
          />
        </Suspense>
      )}

      {foregroundPushNotice && !isNotificationsSnoozed(notificationSnoozeUntil) && (
        <div
          dir="rtl"
          role="alert"
          aria-live="assertive"
          data-testid="foreground-push-notification-banner"
          className="fixed nitro-safe-fixed-top left-1/2 -translate-x-1/2 z-[75] max-w-md w-[calc(100%-24px)] rounded-[22px] bg-white/95 dark:bg-[#0B101D]/95 backdrop-blur-xl border border-violet-500/45 dark:border-[#A78BFA]/45 p-4 shadow-[0_18px_42px_-10px_rgba(15,23,42,0.28)] dark:shadow-[0_22px_50px_-10px_rgba(0,0,0,0.92)] space-y-3"
        >
          <div className="flex items-start justify-between gap-3">
            <button
              type="button"
              onClick={() => {
                const dest = resolvePushActionDestination(
                  foregroundPushNotice.data,
                  isCloudAdmin
                );
                setForegroundPushNotice(null);
                if (dest.route === 'admin' && isCloudAdmin) {
                  setActiveRoute('admin');
                  if (dest.adminSection) {
                    openAdminSectionAndClear(dest.adminSection);
                  }
                  return;
                }
                if (dest.route === 'app-usage') {
                  setConsumptionSubTab('apps');
                  setConsumptionSubTabSignal((n) => n + 1);
                  setActiveRoute(
                    resolveAuthorizedPortalRoute(
                      'usage-analytics',
                      isCloudAdmin,
                      isVerifiedSession
                    )
                  );
                  return;
                }
                setActiveRoute(
                  resolveAuthorizedPortalRoute(dest.route, isCloudAdmin, isVerifiedSession)
                );
              }}
              className="flex items-start gap-3 text-right min-w-0 flex-1 cursor-pointer"
            >
              <span className="w-10 h-10 rounded-xl bg-violet-500/14 dark:bg-[#8B5CF6]/18 border border-violet-500/35 dark:border-[#A78BFA]/42 flex items-center justify-center text-violet-700 dark:text-[#C4B5FD] shrink-0">
                <BellRing className="w-5 h-5" />
              </span>
              <span className="min-w-0 space-y-0.5">
                <span
                  data-testid="foreground-push-brand-header"
                  className="block text-base sm:text-[17px] font-black text-slate-900 dark:text-white leading-tight tracking-tight"
                >
                  {NITRO_NOTIFICATION_BRAND_TITLE_AR}
                </span>
                <span className="block text-xs sm:text-[13px] font-black text-slate-800 dark:text-slate-100 leading-snug">
                  {foregroundPushNotice.title}
                </span>
                {foregroundPushNotice.body && (
                  <span className="block text-[11px] text-slate-600 dark:text-[#CBD5E1] leading-relaxed line-clamp-3">
                    {foregroundPushNotice.body}
                  </span>
                )}
              </span>
            </button>
            <button
              type="button"
              aria-label="إغلاق الإشعار"
              onClick={() => setForegroundPushNotice(null)}
              className="min-w-[38px] min-h-[38px] rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-white/[0.06] dark:hover:bg-white/[0.12] text-slate-500 dark:text-slate-300 inline-flex items-center justify-center shrink-0 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="pt-2.5 border-t border-slate-900/10 dark:border-white/[0.10] grid grid-cols-2 gap-2">
            <button
              type="button"
              data-testid="foreground-push-disable-btn"
              onClick={handleOpenDisableNotificationsGuide}
              className="min-h-[40px] px-2.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/18 dark:bg-rose-500/14 dark:hover:bg-rose-500/24 border border-rose-500/30 dark:border-rose-400/35 text-rose-700 dark:text-rose-200 text-[11px] font-black inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            >
              <BellOff className="w-3.5 h-3.5 shrink-0" />
              <span>{NOTIFICATION_ACTION_DISABLE_LABEL_AR}</span>
            </button>
            <button
              type="button"
              data-testid="foreground-push-snooze-btn"
              onClick={handleSnoozeNotifications12h}
              className="min-h-[40px] px-2.5 rounded-xl bg-slate-900/5 hover:bg-slate-900/10 dark:bg-white/[0.06] dark:hover:bg-white/[0.12] border border-slate-900/12 dark:border-white/[0.12] text-slate-700 dark:text-[#E2E8F0] text-[11px] font-black inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            >
              <MoonStar className="w-3.5 h-3.5 shrink-0" />
              <span>{NOTIFICATION_ACTION_SNOOZE_LABEL_AR}</span>
            </button>
          </div>
        </div>
      )}

      {toastNotice && (
        <div
          role="status"
          aria-live="polite"
          data-testid="portal-brief-toast"
          className={`fixed left-1/2 -translate-x-1/2 z-[60] max-w-sm w-[calc(100%-24px)] rounded-2xl glass-tier-2 glass-specular-edge border-emerald-500/40 dark:border-emerald-400/40 px-4 py-2.5 flex items-center gap-2 text-xs font-extrabold text-emerald-700 dark:text-emerald-300 transition-opacity duration-200 ${
            isCloudAdmin && isVerifiedSession && activeScreenNotification
              ? 'nitro-safe-fixed-top-offset'
              : 'nitro-safe-fixed-top'
          }`}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" strokeWidth={1.85} />
          <span className="truncate">{toastNotice}</span>
        </div>
      )}

      <DepthRecessShell
        recessed={isAnyOverlayOpen}
        className={`relative z-10 w-full mx-auto flex-1 flex flex-col min-w-0 ${
          activeRoute === 'home' && screen === 'login'
            ? 'max-w-[740px] lg:max-w-[1040px]'
            : 'max-w-[740px]'
        } ${
          !isVerifiedSession && activeRoute === 'profile'
            ? 'nitro-safe-main-pad-guest'
            : 'nitro-safe-main-pad-nav'
        }`}
      >
        <UtilitySideDrawerTrigger
          isOpen={sideDrawerOpen}
          onOpen={() => setSideDrawerOpen(true)}
          showDrawerTrigger={isVerifiedSession}
          showProfileButton={true}
          isProfileActive={activeRoute === 'profile'}
          onOpenProfile={() => {
            if (!isVerifiedSession) {
              setProfileAuthMode('register');
              setProfileAuthModeSignal((n) => n + 1);
            }
            setActiveRoute('profile');
            scrollToTopInstant();
          }}
          onPreloadProfile={() => preloadPortalTarget('profile')}
          profileAvatarData={userProfile?.avatarData}
          unreadAdminCount={
            isCloudAdmin ? getTotalUnreadSupportCount(adminThreads) : 0
          }
          accountMasked={resolveHeaderAccountLabel({
            loggedIn: session.loggedIn,
            username: session.username,
            isAdmin: isCloudAdmin,
            adminDisplayName: effectiveAdminDisplayName,
          })}
          customerName={
            isVerifiedSession
              ? resolvedAccountName || (isCloudAdmin ? effectiveAdminDisplayName : '')
              : ''
          }
          isAdmin={isCloudAdmin}
          isVerifiedSession={isVerifiedSession}
          adminDisplayName={effectiveAdminDisplayName}
          isVoucherLoggedIn={session.loggedIn}
          onVoucherLogout={handleVoucherLogout}
          onStatusPillClick={() => {
            setActiveRoute('home');
            if (session.loggedIn) {
              setScreen('status');
            }
          }}
        />

        {appUpdate.isBannerVisible && appUpdate.updateState && (
          <div className="mb-3">
            <AppUpdateProgressCard
              state={appUpdate.updateState}
              isAdmin={isCloudAdmin}
              isMinimized={appUpdate.isMinimized}
              onToggleMinimized={appUpdate.setMinimized}
              onStartInstall={() => void appUpdate.startInstallNow()}
              onApplyNow={appUpdate.applyUpdateNow}
              onRetry={() => void appUpdate.checkForUpdatesNow()}
              onDismiss={appUpdate.dismissUpdateBanner}
            />
          </div>
        )}

        {activeBroadcastTicker &&
          activeBroadcastTicker.id !== dismissedBroadcastId && (
            <div className="mb-3">
              <BroadcastTickerBar
                alert={activeBroadcastTicker}
                onNavigateRoute={(route) => {
                  const authorized = resolveAuthorizedPortalRoute(
                    route,
                    isCloudAdmin,
                    isVerifiedSession
                  );
                  setActiveRoute(authorized);
                }}
                onDismiss={(broadcastId) => {
                  setDismissedBroadcastId(broadcastId);
                  try {
                    window.localStorage.setItem(
                      'nitro_dismissed_broadcast_id_v1',
                      broadcastId
                    );
                  } catch {
                    // Ignore storage quota errors
                  }
                }}
              />
            </div>
          )}

        <AnimatePresence mode="wait" initial={false}>
        <CinematicRouteStage routeKey={activeRoute} className="w-full min-w-0 flex-1 flex flex-col">
        {activeRoute === 'home' && (
          <ErrorBoundary scopeLabel="نظام الاتصال" compact resetKey={screen}>
            {screen === 'login' && !session.loggedIn && (
              <div
                data-testid="home-unified-container"
                className="relative isolate rounded-[28px] p-0 sm:p-2 lg:p-5 dark:p-4 dark:sm:p-5 dark:lg:p-6"
              >
                {/* Dedicated Leaf Glass Layer: cohesive matte card in dark mode, clean canvas in light mode */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none !absolute inset-0 rounded-[28px] overflow-hidden opacity-0 dark:opacity-100 glass-tier-1 glass-specular-edge nn-cockpit-vault transition-opacity duration-200"
                >
                  <span className="pointer-events-none absolute inset-x-8 top-0 h-px opacity-50 bg-gradient-to-r from-transparent via-[#A78BFA]/45 to-transparent" />
                </div>

                <div className="relative z-10 space-y-4">
                {captivePortalState.captivePortalActive && (
                  <div
                    role="status"
                    data-testid="captive-portal-login-banner"
                    className="rounded-2xl bg-violet-500/[0.06] dark:bg-white/[0.04] border border-violet-500/30 dark:border-[#A78BFA]/30 px-4 py-3 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-9 h-9 rounded-xl bg-violet-500/12 dark:bg-[#8B5CF6]/18 border border-violet-500/32 dark:border-[#A78BFA]/35 flex items-center justify-center text-violet-700 dark:text-[#C4B5FD] shrink-0">
                        <Wifi className="w-4 h-4" />
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                          نظام نيترو ينتظر تسجيل الدخول
                        </div>
                        <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 truncate">
                          {captivePortalState.ssid
                            ? `الشبكة: ${captivePortalState.ssid}`
                            : 'أدخل رقم الكرت لإتمام المصادقة وفتح الإنترنت'}
                        </div>
                      </div>
                    </div>
                    {captivePortalState.hasSystemToken && (
                      <button
                        type="button"
                        onClick={() => handleCancelCaptivePortalSession(false)}
                        className="min-h-[36px] px-3 rounded-xl bg-slate-900/5 hover:bg-slate-900/10 dark:bg-white/[0.06] dark:hover:bg-white/[0.12] text-[11px] font-bold text-slate-700 dark:text-slate-200 shrink-0 cursor-pointer transition-colors"
                      >
                        إخفاء
                      </button>
                    )}
                  </div>
                )}

                {sectionLock.isLocked ? (
                  <NitroNetworkSectionLockCard
                    sectionLabelAr={getNitroLockedSectionLabelAr('hotspot-login')}
                    lockPolicy={sectionLock}
                    isRechecking={isRecheckingNetwork}
                    onRecheck={recheckNetworkNow}
                    onOpenWifiSettings={openNetworkWifiSettings}
                    testId="hotspot-login-network-lock"
                  />
                ) : (
                  <form
                    onSubmit={handleLoginSubmit}
                    noValidate
                    className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-0 lg:items-stretch"
                  >
                    <div className="lg:col-span-7 lg:pe-6 flex flex-col">
                      <VoucherCommandDeck
                        embedded
                        isSinking={isSinkingToConnected}
                        cardInput={cardInput}
                        onCardChange={handleCardChange}
                        onCardBlur={() => setCardTouched(true)}
                        cardValidation={cardValidation}
                        showCardError={showCardError}
                        showCardSuccess={showCardSuccess}
                        isShaking={isShaking}
                        isConnecting={isConnecting}
                        savedCards={savedCards}
                        usedVouchers={usedVouchers}
                        availableGifts={
                          isVerifiedSession && !isCloudAdmin
                            ? customerMyPrizes
                            : undefined
                        }
                        userUid={
                          isVerifiedSession && !isCloudAdmin
                            ? (firebaseUser?.uid ?? null)
                            : null
                        }
                        onSelectSavedCard={(username) => {
                          setCardInput(username);
                          setCardTouched(true);
                        }}
                        onRemoveSavedCard={handleRemoveSavedCard}
                        onOpenQrScanner={() => setQrModalOpen(true)}
                        onSubmit={handleLoginSubmit}
                      />
                    </div>

                    <div className="lg:col-span-5 pt-2 dark:pt-4 dark:border-t dark:border-white/[0.06] lg:pt-0 lg:border-t-0 lg:ps-6 lg:border-s lg:border-slate-300/55 lg:dark:border-white/[0.08] space-y-2.5 lg:space-y-3 flex flex-col justify-between">
                      <SpeedSelectorGrid
                        speedOptions={config.speedOptions}
                        selectedSpeedValue={selectedSpeedValue}
                        onSelectSpeed={handleSelectPreferredSpeed}
                      />

                      <DataSaverModule
                        enabled={blockGoogleUpdates}
                        onToggle={(next) => {
                          if (sectionLock.isLocked) {
                            AndroidBridge.haptic('error');
                            showBriefNotice('أنت غير متصل بشبكة نيترو — تم قفل الإعداد مؤقتاً.');
                            return;
                          }
                          setBlockGoogleUpdates(next);
                        }}
                      />
                    </div>
                  </form>
                )}

                <WeeklyWinnerHomeBanner showcase={weeklyWinnerShowcase} embedded />

                {isVerifiedSession &&
                  !isCloudAdmin &&
                  userWeeklyDeliveries.find((d) => !d.acknowledgedAtMillis) && (
                    <WinnerPrizeNoticeCard
                      delivery={
                        userWeeklyDeliveries.find(
                          (d) => !d.acknowledgedAtMillis
                        )!
                      }
                      onUsePrizeCode={(code) => {
                        setCardInput(code);
                        setCardTouched(true);
                        showBriefNotice(
                          'تم لصق كود الجائزة في خانة الكرت — اضغط دخول للاتصال.'
                        );
                      }}
                      onAcknowledge={async (deliveryId) => {
                        await acknowledgeWeeklyWinnerDelivery(deliveryId);
                        setUserWeeklyDeliveries((prev) =>
                          prev.map((d) =>
                            d.deliveryId === deliveryId
                              ? { ...d, acknowledgedAtMillis: Date.now() }
                              : d
                          )
                        );
                      }}
                    />
                  )}

                <UtilityActionGrid
                  embedded
                  developerName={config.developerName}
                  sliderImages={cloudSliderImages}
                  sliderVisible={portalMedia.sliderVisible}
                  sliderHidden={sliderHidden}
                  onToggleSlider={() => setSliderHidden((v) => !v)}
                />
                </div>
              </div>
            )}

            {session.loggedIn && (screen === 'status' || screen === 'login') && (
              <div className="space-y-3.5" data-testid="connected-home-stage">
                {captivePortalState.wifiConnected &&
                  !captivePortalState.validatedByOs &&
                  (captivePortalState.lastValidationFailedReason === 'CAPTIVE_STILL_ACTIVE' ||
                    captivePortalState.lastValidationFailedReason === 'NO_WIFI') && (
                    <div
                      role="status"
                      data-testid="captive-portal-retry-banner"
                      className="rounded-2xl hud-glass-panel nn-surface-smoked border border-amber-500/40 dark:border-amber-400/40 px-4 py-3 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-extrabold text-amber-800 dark:text-amber-300">
                          تم الدخول بالكرت ولم يكتمل تأكيد النظام بعد
                        </div>
                        <div className="text-[11px] text-slate-600 dark:text-slate-300">
                          اضغط لإعادة فحص النظام وإبلاغ أندرويد بفتح الاتصال.
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={handleRecheckCaptivePortalValidation}
                        className="min-h-[40px] px-3.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-800 dark:text-amber-200 text-[11px] font-black inline-flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>إعادة تأكيد اتصال النظام</span>
                      </button>
                    </div>
                  )}

                {welcomeUiPhase !== 'hidden' && (
                  <ConnectedWelcomeCard
                    packageTitle={resolvedWelcomePackage.title}
                    voucherCode={resolvedWelcomePackage.displayCode}
                    isSinking={welcomeUiPhase === 'sinking' || welcomeUiPhase === 'collapsed'}
                    isCollapsed={welcomeUiPhase === 'collapsed'}
                    animateEntrance={welcomeWasFreshEntrance}
                  />
                )}

                <ConnectionStatusCard
                  session={session}
                  onDisconnect={handleVoucherLogout}
                  animateEntrance={welcomeWasFreshEntrance && welcomeUiPhase === 'visible'}
                />

                <SpeedSelectorGrid
                  speedOptions={config.speedOptions}
                  selectedSpeedValue={session.speedValue || selectedSpeedValue}
                  onSelectSpeed={(nextSpeed) => {
                    handleSelectPreferredSpeed(nextSpeed);
                    handleSwitchSessionSpeed(nextSpeed);
                  }}
                />

                <LiveSessionTelemetry
                  hideTopVoucherBanner
                  session={session}
                  sessionSpeedOption={sessionSpeedObj}
                  speedOptions={config.speedOptions}
                  dailyMbSeries={isVerifiedSession ? realDailyMbSeries : undefined}
                  showDailyUsage={isVerifiedSession}
                  userUid={
                    isVerifiedSession && !isCloudAdmin
                      ? (firebaseUser?.uid ?? null)
                      : null
                  }
                  availableGifts={
                    isVerifiedSession && !isCloudAdmin
                      ? customerMyPrizes
                      : undefined
                  }
                  onChangeSessionSpeed={handleSwitchSessionSpeed}
                  onToggleSessionDataSaver={handleToggleSessionDataSaver}
                  isSwitchingSpeedOrUpdates={isSwitchingSpeedOrUpdates}
                  onOpenUsageAnalytics={
                    isVerifiedSession
                      ? () => {
                          setConsumptionSubTab('all');
                          setConsumptionSubTabSignal((n) => n + 1);
                          setActiveRoute('usage-analytics');
                        }
                      : undefined
                  }
                  onOpenDiagnostics={() => setDiagnosticsModalOpen(true)}
                  onVoucherLogout={handleVoucherLogout}
                  onQuickSwitchVoucher={(backupCode) => {
                    handleVoucherLogout();
                    setCardInput(backupCode);
                    setCardTouched(true);
                    showBriefNotice('تم تجهيز الكرت الاحتياطي — اضغط دخول للاتصال فوراً.');
                  }}
                  onRefreshTelemetry={() => void handleRefreshUsageAnalytics()}
                  isRefreshing={isRefreshingTelemetry}
                />
              </div>
            )}

            {screen === 'block' && (
              <motion.div
                initial={{ opacity: 0, scale: 0.98 }}
                animate={{ opacity: 1, scale: 1 }}
                className="mt-3 rounded-[26px] hud-glass-panel p-4 sm:p-6 space-y-4 overflow-hidden"
              >
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-rose-500/70 to-transparent"
                />
                <div className="rounded-2xl hud-subpanel border border-rose-500/40 p-6 text-center space-y-2">
                  <Ban className="w-9 h-9 text-rose-500 mx-auto" />
                  <h2 className="text-xl font-bold text-rose-600 dark:text-rose-300">
                    أنت محظور
                  </h2>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    تم حظرك بسبب تجاوز الحد المسموح من المحاولات الخاطئة
                  </p>
                </div>

                <div className="rounded-2xl hud-subpanel p-6 text-center space-y-4">
                  <div className="text-sm font-bold text-slate-900 dark:text-white">
                    بقي على فك الحظر
                  </div>
                  <div className="text-xl font-black text-rose-600 dark:text-rose-300 tabular-nums">
                    {formatCountdown(blockRemainingMs)}
                  </div>
                  <a
                    href={`tel:${config.phoneNumber}`}
                    onClick={(e) => {
                      if (AndroidBridge.hasNativeInterface()) {
                        e.preventDefault();
                        AndroidBridge.openExternalUrl(
                          `tel:${config.phoneNumber}`
                        );
                      }
                    }}
                    className="min-h-[48px] inline-flex items-center justify-center px-4 py-2.5 rounded-xl hud-action-tile text-violet-700 dark:text-[#C4B5FD] text-xs font-bold"
                  >
                    اتصل بنا ({config.phoneNumber})
                  </a>
                </div>
              </motion.div>
            )}
          </ErrorBoundary>
        )}

        {isVerifiedSession &&
          (activeRoute === 'usage-analytics' || activeRoute === 'app-usage') && (
            <ErrorBoundary
              scopeLabel="الاستهلاك"
              compact
              resetKey={activeRoute}
            >
              <Suspense
                fallback={
                  <SectionLoadingFallback label="جاري تحميل قسم الاستهلاك..." />
                }
              >
                <ConsumptionHubView
                  appUsagePeriod={appUsagePeriod}
                  onSelectAppUsagePeriod={setAppUsagePeriod}
                  sessionStartMillis={
                    voucherSessions.find((s) => s.endedAtMillis === null)
                      ?.loginAtMillis ?? fallbackSessionStartMillis
                  }
                  records={dailyUsageRecords}
                  usedVouchers={usedVouchers}
                  voucherSessions={voucherSessions}
                  packages={config.packages}
                  selectedUsagePeriod={usagePeriod}
                  onSelectUsagePeriod={setUsagePeriod}
                  activeVoucherCode={session.loggedIn ? session.username || '' : ''}
                  remainingBytes={session.loggedIn ? session.remainBytesTotal : 0}
                  remainingTimeSeconds={
                    session.loggedIn
                      ? parseDurationToSeconds(session.sessionTimeLeft)
                      : 0
                  }
                  hasDataQuota={
                    session.loggedIn
                      ? Boolean(session.hasDataQuota) || session.remainBytesTotal > 0
                      : undefined
                  }
                  hasTimeLimit={
                    session.loggedIn
                      ? Boolean(session.sessionTimeLeft?.trim())
                      : undefined
                  }
                  onRefresh={() => void handleRefreshUsageAnalytics()}
                  onAutoRefresh={handleSilentAutoRefreshUsage}
                  isRefreshing={isRefreshingTelemetry}
                  initialSubTab={
                    activeRoute === 'app-usage' ? 'apps' : consumptionSubTab
                  }
                  subTabSignal={consumptionSubTabSignal}
                  onActiveSubTabChange={setConsumptionSubTab}
                  highlightedPackageName={highlightedAppPackage}
                  networkLock={sectionLock}
                  isRecheckingNetwork={isRecheckingNetwork}
                  onRecheckNetwork={recheckNetworkNow}
                  onOpenWifiSettings={openNetworkWifiSettings}
                />
              </Suspense>
            </ErrorBoundary>
          )}

        {isVerifiedSession && activeRoute === 'games' && (
          <NoirProtectedBoundary domain="nitro-scratch-cards">
            <ErrorBoundary
              scopeLabel="بطائق نيترو"
              compact
              resetKey={activeRoute}
            >
              <Suspense
                fallback={<SectionLoadingFallback label="جاري تجهيز بطائق نيترو..." />}
              >
                <LuckGamesView
                  userUid={localActorUid}
                  activeVoucher={session.loggedIn ? session.username || '' : ''}
                  isActiveVoucherLive={session.loggedIn}
                  verifiedUsedVouchers={usedVouchers}
                  activeProfile={sessionSpeedObj?.name ?? 'السرعة الافتراضية'}
                  winners={getLatestTenWinners(publicWinnersList, 10)}
                  remainingAttemptsOverride={
                    userProfile?.remainingGameAttempts ??
                    adminCustomers.find((c) => c.uid === localActorUid)
                      ?.remainingAttempts ??
                    0
                  }
                  onRemainingAttemptsChange={stableOnRemainingAttemptsChange}
                  onCheckedVoucherChange={setCheckedWheelVoucher}
                  activeWheelAd={activeWheelAd}
                  wheelAdSessionId={wheelAdSessionId}
                  onWheelAdClose={stableCloseWheelAd}
                  onWheelAdRewardClaimed={handleAdRewardClaimed}
                  onWheelAdDailyLimitReached={showBriefNotice}
                  onRequestNextWheelAd={handleRequestNextWheelAd}
                  eligibleWheelAdsCount={eligibleWheelAds.length}
                  wheelAdsConfiguredCount={wheelAdsConfigured.length}
                  nextWheelAdRewardAttempts={nextWheelAdPreview?.rewardAttempts ?? 0}
                  dailyWheelLimitReached={dailyWheelLimitReached}
                  gameEnabled={effectiveWheelGovernance.gameEnabled !== false}
                  revealThreshold={
                    clampRevealThresholdPercent(
                      effectiveWheelGovernance.revealThresholdPercent
                    ) / 100
                  }
                  savedGifts={customerMyPrizes}
                  onGiftsChanged={setCustomerMyPrizes}
                  onOpenGiftBox={stableOpenGiftBox}
                />
              </Suspense>
            </ErrorBoundary>
          </NoirProtectedBoundary>
        )}

        {isVerifiedSession && activeRoute === 'rewards' && (
          <NoirProtectedBoundary domain="rewards-hub">
            <ErrorBoundary
              scopeLabel="هدايا نيترو"
              compact
              resetKey={activeRoute}
            >
              <Suspense
                fallback={<SectionLoadingFallback label="جاري تجهيز هدايا نيترو..." />}
              >
                <RewardsHubView
                  userUid={localActorUid}
                  currentUserDisplayName={resolvedAccountName}
                  isAdmin={isCloudAdmin}
                  remainingAttempts={
                    userProfile?.remainingGameAttempts ??
                    adminCustomers.find((c) => c.uid === localActorUid)
                      ?.remainingAttempts ??
                    0
                  }
                  onNitroPointsChange={stableOnRemainingAttemptsChange}
                  resetSignal={rewardsHubResetSignal}
                  initialSubView={rewardsSubView}
                  subViewSignal={rewardsSubViewSignal}
                  onActiveSubViewChange={setRewardsSubView}
                  luckGamesProps={{
                    userUid: localActorUid,
                    activeVoucher: session.loggedIn ? session.username || '' : '',
                    isActiveVoucherLive: session.loggedIn,
                    verifiedUsedVouchers: usedVouchers,
                    activeProfile: sessionSpeedObj?.name ?? 'السرعة الافتراضية',
                    winners: getLatestTenWinners(publicWinnersList, 10),
                    remainingAttemptsOverride:
                      userProfile?.remainingGameAttempts ??
                      adminCustomers.find((c) => c.uid === localActorUid)
                        ?.remainingAttempts ??
                      0,
                    onRemainingAttemptsChange: stableOnRemainingAttemptsChange,
                    onCheckedVoucherChange: setCheckedWheelVoucher,
                    activeWheelAd,
                    wheelAdSessionId,
                    onWheelAdClose: stableCloseWheelAd,
                    onWheelAdRewardClaimed: handleAdRewardClaimed,
                    onWheelAdDailyLimitReached: showBriefNotice,
                    onRequestNextWheelAd: handleRequestNextWheelAd,
                    eligibleWheelAdsCount: eligibleWheelAds.length,
                    wheelAdsConfiguredCount: wheelAdsConfigured.length,
                    nextWheelAdRewardAttempts:
                      nextWheelAdPreview?.rewardAttempts ?? 0,
                    dailyWheelLimitReached,
                    gameEnabled: effectiveWheelGovernance.gameEnabled !== false,
                    revealThreshold:
                      clampRevealThresholdPercent(
                        effectiveWheelGovernance.revealThresholdPercent
                      ) / 100,
                    savedGifts: customerMyPrizes,
                    onGiftsChanged: setCustomerMyPrizes,
                    onOpenGiftBox: stableOpenGiftBox,
                  }}
                />
              </Suspense>
            </ErrorBoundary>
          </NoirProtectedBoundary>
        )}

        {isVerifiedSession && activeRoute === 'chat' && (
          <ErrorBoundary scopeLabel="الدعم الفني" compact resetKey={activeRoute}>
            <Suspense
              fallback={<SectionLoadingFallback label="جاري فتح محادثة الدعم..." />}
            >
              <SupportChatView
                messages={subscriberChatMessages}
                isCloudSynced={authState === 'verified'}
                isSending={isChatSending}
                supportAdminName={effectiveAdminDisplayName}
                onSendMessage={handleSendSupportMessage}
                onRetryMessage={handleRetrySupportMessage}
                onBack={() => handleSelectBottomTab('home')}
                supportInboxNotices={supportInboxNotices}
                onMarkSupportNoticeRead={markNoticeAsRead}
                onDismissSupportNotice={dismissNotice}
                onDismissAllSupportNotices={dismissAllNotices}
                onOpenDiagnostics={() => setDiagnosticsModalOpen(true)}
              />
            </Suspense>
          </ErrorBoundary>
        )}

        {isVerifiedSession && activeRoute === 'more' && (
          <ErrorBoundary scopeLabel="المزيد" compact resetKey={activeRoute}>
            <Suspense
              fallback={<SectionLoadingFallback label="جاري تحميل الخدمات..." />}
            >
              <SubscriberMoreView
                config={config}
                isHotspotLoggedIn={session.loggedIn}
                isCloudAdmin={isCloudAdmin}
                onBlockedAction={showBriefNotice}
                onNavigateTab={handleSelectBottomTab}
                onOpenVoucherProtection={() => {
                  preloadPortalTarget('voucher-protection');
                  setActiveRoute('voucher-protection');
                  scrollToTopInstant();
                }}
                voucherProtectionSummary={{
                  guardsCount: ownedGuards.length,
                  activeSessionsCount: activeConnectedSessions.filter((sess) => {
                    const guard = ownedGuards.find(
                      (g) =>
                        g.voucherHash.toLowerCase() ===
                        sess.voucherHash.toLowerCase()
                    );
                    const sessUid = (sess.actorUid || '').trim();
                    const ownerUid = (guard?.ownerUid || '').trim();
                    if (!guard) return Boolean(sessUid);
                    return !sessUid || sessUid !== ownerUid;
                  }).length,
                  alertsCount: multiUseIncidents.length,
                }}
              />
            </Suspense>
          </ErrorBoundary>
        )}

        {isVerifiedSession && activeRoute === 'voucher-protection' && (
          <ErrorBoundary
            scopeLabel="حماية الكروت"
            compact
            resetKey={activeRoute}
          >
            <Suspense
              fallback={<SectionLoadingFallback label="جاري تحميل حماية الكروت..." />}
            >
              <VoucherProtectionPage
                ownedGuards={ownedGuards}
                activeConnectedSessions={activeConnectedSessions}
                incidents={multiUseIncidents}
                blocks={multiUseBlocks}
                allowedActorKeys={allowedActorKeys}
                archivedRejectedNotices={archivedRejectedNotices}
                isBusy={isMultiUseBusy}
                onBack={() => {
                  setActiveRoute('more');
                  scrollToTopInstant();
                }}
                onIncidentAction={handleActionOnLoggedIncident}
                onToggleBlock={handleToggleBlock}
                onDeleteArchivedNotice={removeArchivedRejectedNotice}
              />
            </Suspense>
          </ErrorBoundary>
        )}

        {isVerifiedSession && activeRoute === 'settings' && (
          <ErrorBoundary scopeLabel="الإعدادات" compact resetKey={activeRoute}>
            <Suspense
              fallback={<SectionLoadingFallback label="جاري تحميل الإعدادات..." />}
            >
              <SubscriberSettingsView
                alertSettings={alertSettings}
                session={session}
                onUpdateAlertSettings={handleUpdateAlertSettings}
                onOpenPermissionsModal={() => setShowPermissionsModal(true)}
                themeMode={themeMode}
                onToggleThemeMode={onToggleThemeMode}
                notificationSnoozeUntil={notificationSnoozeUntil}
                onSnoozeNotifications12h={handleSnoozeNotifications12h}
                onResumeNotifications={handleResumeNotifications}
                onOpenDisableNotificationsGuide={handleOpenDisableNotificationsGuide}
                networkLock={sectionLock}
                isRecheckingNetwork={isRecheckingNetwork}
                onRecheckNetwork={recheckNetworkNow}
                onOpenWifiSettings={openNetworkWifiSettings}
                onCheckForUpdates={appUpdate.checkForUpdatesNow}
                isCheckingForUpdates={appUpdate.isCheckingManually}
                updateCheckFeedback={appUpdate.manualCheckFeedback}
              />
            </Suspense>
          </ErrorBoundary>
        )}

        {activeRoute === 'profile' && (
          <ErrorBoundary scopeLabel="حساب العميل" compact resetKey={activeRoute}>
            <Suspense
              fallback={<SectionLoadingFallback label="جاري تحميل صفحة الحساب..." />}
            >
              <ProfileAuthView
                authState={authState}
                initialAuthMode={profileAuthMode}
                authModeSignal={profileAuthModeSignal}
                userEmail={firebaseUser?.email ?? userProfile?.email ?? ''}
                userProfile={userProfile}
                activeVoucherCode={session.loggedIn ? session.username : ''}
                isVoucherLoggedIn={session.loggedIn}
                onVoucherLogout={handleVoucherLogout}
                onLogin={loginUserAccount}
                onRegister={async (params) => {
                  const res = await registerUserAccount(params);
                  if (res.ok) {
                    markPostSignupPermissionsPending(res.uid);
                    const gateOpened = evaluateMandatoryPostSignupGate(res.uid);
                    markAccountOnboardingPending(res.uid);
                    if (!gateOpened) {
                      openOnboardingGuide({
                        firstTime: true,
                        uid: res.uid,
                        userName: params.fullName.trim(),
                      });
                    }
                  }
                  return res;
                }}
                onGoogleLogin={loginWithGooglePopup}
                needsProfileCompletion={needsGoogleProfileCompletion}
                onCompleteGoogleProfile={async (params) => {
                  const res = await completeGoogleUserProfile(params);
                  if (!res.ok) return { ok: false as const, error: res.error };
                  setUserProfile(res.profile);
                  markPostSignupPermissionsPending(res.profile.uid);
                  const gateOpened = evaluateMandatoryPostSignupGate(res.profile.uid);
                  if (!hasSeenAccountOnboarding(res.profile.uid)) {
                    markAccountOnboardingPending(res.profile.uid);
                    if (!gateOpened) {
                      openOnboardingGuide({
                        firstTime: true,
                        uid: res.profile.uid,
                        userName: res.profile.fullName,
                      });
                    }
                  }
                  return { ok: true as const, welcomeGiftDelivered: res.welcomeGiftDelivered };
                }}
                onSendPasswordReset={sendPasswordReset}
                onCheckVerification={async () => { const verified = await checkCurrentEmailVerification(); if (verified) setAuthState('verified'); return verified; }}
                onResendVerification={async () => { const res = await resendCurrentVerificationEmail(); if (res.status === 'already_verified') setAuthState('verified'); return res; }}
                onUpdateProfile={handleUpdateAccountProfile}
                onChangePassword={changeUserPassword}
                onLogout={logoutAccount}
                onBackToVoucherEntry={() => {
                  setActiveRoute('home');
                  scrollToTopInstant();
                }}
                isAdmin={isCloudAdmin}
                fallbackDisplayName={resolvedAccountName}
                savedGifts={customerMyPrizes}
                onOpenGiftBox={() => {
                  void refreshCustomerGiftBox();
                  setGiftBoxModalOpen(true);
                }}
              />
            </Suspense>
          </ErrorBoundary>
        )}

        {activeRoute === 'admin' && isCloudAdmin && (
          <ErrorBoundary
            scopeLabel="لوحة الإدارة العليا MT"
            compact
            resetKey={`${activeRoute}:${adminSection}`}
          >
            <Suspense
              fallback={<SectionLoadingFallback label="جاري تحميل لوحة الإدارة العليا MT..." />}
            >
              <AdminDashboardView
                activeSection={adminSection}
                hubViewMode={adminHubViewMode}
                pinnedSections={pinnedAdminSections}
                unseenCounts={sectionUnseenCounts}
                notificationLog={notificationLog}
                onMarkNotificationRead={handleMarkNotificationRead}
                onMarkAllNotificationsRead={handleMarkAllNotificationsRead}
                onResetNotifications={handleResetAdminNotifications}
                onSelectSection={openAdminSectionAndClear}
                onTogglePinSection={handleTogglePinAdminSection}
                onReturnToHub={() => {
                  setAdminHubViewMode('hub');
                  scrollToTopInstant();
                }}
                isCloudAdmin={isCloudAdmin}
                adminDisplayName={effectiveAdminDisplayName}
                onBack={() => setActiveRoute('home')}
                customers={adminCustomers}
                customerVoucherUsages={customerVoucherUsages}
                onMessageCustomer={handleOpenCustomerChat}
                pendingSyncCount={pendingSyncCount}
                onUpdateCustomer={handleUpdateAdminCustomer}
                onDisableCustomer={handleDisableAdminCustomer}
                onPermanentDeleteCustomer={handlePermanentDeleteAdminCustomer}
                onSyncAllCustomersNow={() => triggerLiveHybridSync(false)}
                isSyncingCustomers={isSyncBusy}
                winners={gameWinners}
                onUpdateWinnerDeliveryStatus={handleUpdateWinnerDeliveryStatus}
                onRevealPrizeCode={handleRevealPrizeCodeForAdmin}
                onDeleteWinners={handleDeleteWheelWinners}
                prizes={prizeInventory}
                onBulkAddPrizes={handleBulkAddPrizes}
                onUpdatePrizeStatus={handleUpdatePrizeStatus}
                onDeletePrizes={handleDeletePrizes}
                threads={adminThreads}
                selectedChatTarget={adminChatTarget}
                onClearChatTarget={() => setAdminChatTarget(null)}
                onSelectThread={handleSelectAdminThread}
                onUpdateThreadStatus={handleUpdateThreadStatus}
                onSetThreadHidden={handleSetSupportThreadHidden}
                onSendAdminReply={handleSendAdminReply}
                dbSizeSummary={dbSizeSummary}
                dbSizeHistory={dbSizeHistory}
                dbOpsLogs={dbOpsLogs}
                relaySummary={relaySummary}
                activeResetEpoch={activeResetEpoch}
                isDbControlBusy={isDbControlBusy}
                onRefreshDbMetrics={handleRefreshDbMetrics}
                onManualCleanup25Percent={adminRouteHandlers.onManualCleanup25Percent}
                onCleanupRelayDocs={adminRouteHandlers.onCleanupRelayDocs}
                onUpdateRelayTtlHours={adminRouteHandlers.onUpdateRelayTtlHours}
                onCreateEncryptedBackup={createEncryptedMasterBackup}
                onRestoreEncryptedBackup={adminRouteHandlers.onRestoreEncryptedBackup}
                onVerifyMtPassword={reauthenticateCurrentUserPassword}
                onExecuteMasterReset={adminRouteHandlers.onExecuteMasterReset}
                onInspectLegacyCounts={async () => {
                  const mod = await import('../services/relaySyncService');
                  return mod.inspectLegacyFirestoreCounts();
                }}
                onRunLegacyMigration={adminRouteHandlers.onRunLegacyMigration}
                onCleanupLegacyFirestore={adminRouteHandlers.onCleanupLegacyFirestore}
                ads={adminAds}
                adStats={adStats}
                adAnalytics={adAnalyticsSummary}
                adAnalyticsPeriod={adAnalyticsPeriod}
                onChangeAdAnalyticsPeriod={setAdAnalyticsPeriod}
                onRefreshAdAnalytics={async () => {
                  setAdStats(await fetchAdDailyStatsOnce());
                }}
                onSaveAd={async (
                  input: AdCampaignInput,
                  existingAd,
                  onProgress
                ) => {
                  await saveAdCampaign(input, existingAd, onProgress);
                }}
                onToggleAdEnabled={toggleAdEnabled}
                onArchiveAd={setAdArchived}
                onDeleteAd={deleteAdCampaign}
                portalMedia={portalMedia}
                onSavePortalMedia={async (nextMedia) => {
                  await savePortalMediaConfig(nextMedia, firebaseUser?.uid);
                }}
                onUploadPortalMediaFile={uploadPortalMediaFile}
                wheelGovernance={effectiveWheelGovernance}
                packages={config.packages}
                usedVouchers={usedVouchers}
                onSaveWheelGovernance={adminRouteHandlers.onSaveWheelGovernance}
                portalConfig={config}
                onSaveDropdownContent={adminRouteHandlers.onSaveDropdownContent}
                weeklyArchives={weeklyTopConsumerArchives}
                topConsumersLastUpdatedAtMillis={topConsumersLastUpdatedAtMillis}
                weeklyShowcase={weeklyWinnerShowcase}
                weeklyRewardConfig={weeklyRewardConfig}
                weeklyCompetitionReset={weeklyCompetitionReset}
                weeklyPrizeCodes={weeklyPrizeCodes}
                weeklyDeliveries={adminWeeklyDeliveries}
                onToggleHomeWinnerVisibility={adminRouteHandlers.onToggleHomeWinnerVisibility}
                onSaveWeeklyRewardConfig={adminRouteHandlers.onSaveWeeklyRewardConfig}
                onAddWeeklyPrizeCodes={adminRouteHandlers.onAddWeeklyPrizeCodes}
                onDeleteWeeklyPrizeCode={adminRouteHandlers.onDeleteWeeklyPrizeCode}
                onSendWeeklyPrizeNow={adminRouteHandlers.onSendWeeklyPrizeNow}
                onRefreshTopConsumers={adminRouteHandlers.onRefreshTopConsumers}
                onAnnounceWeeklyWinnerAndResetContestants={
                  adminRouteHandlers.onAnnounceWeeklyWinnerAndResetContestants
                }
                onApplyWeeklyArchiveCorrection={adminRouteHandlers.onApplyWeeklyArchiveCorrection}
                onCheckForUpdates={appUpdate.checkForUpdatesNow}
                isCheckingForUpdates={appUpdate.isCheckingManually}
                updateCheckFeedback={appUpdate.manualCheckFeedback}
              />
            </Suspense>
          </ErrorBoundary>
        )}
        </CinematicRouteStage>
        </AnimatePresence>
      </DepthRecessShell>

      {/* Animated Floating Ad Overlay (subscribers only; excluded for MT Admin and admin/profile routes) */}
      {isVerifiedSession &&
        !isCloudAdmin &&
        activeRoute !== 'admin' &&
        activeRoute !== 'profile' &&
        activeOverlayAd && (
          <Suspense fallback={null}>
            <AdDisplayOverlay
              ad={activeOverlayAd}
              placement="OVERLAY"
              sessionId={overlaySessionId}
              voucherCode={sessionVoucherSnapshot || ''}
              onClose={() => setActiveOverlayAd(null)}
              onRewardClaimed={handleAdRewardClaimed}
              onDailyLimitReached={(msg) => {
                setActiveOverlayAd(null);
                showBriefNotice(msg);
              }}
            />
          </Suspense>
        )}

      <BottomNavBar
        activeRoute={activeRoute}
        onSelectTab={handleSelectBottomTab}
        onSelectPopoverAction={handleSelectBottomNavPopoverAction}
        popoverContext={bottomNavPopoverContext}
        onPreloadTab={handlePreloadBottomTab}
        onPreloadAdminHub={() => preloadPortalTarget('admin')}
        onPreloadAdminSection={handlePreloadAdminSection}
        onPreloadLogin={() => preloadPortalTarget('profile')}
        isAuthenticated={isVerifiedSession}
        isAdmin={isCloudAdmin}
        activeAdminSection={adminSection}
        adminHubViewMode={adminHubViewMode}
        pinnedAdminSections={pinnedAdminSections}
        sectionUnseenCounts={sectionUnseenCounts}
        onSelectAdminShortcut={openAdminSectionAndClear}
        onOpenAdminHub={() => {
          if (!isCloudAdmin) return;
          setAdminHubViewMode('hub');
          setActiveRoute('admin');
          scrollToTopInstant();
        }}
        unreadAdminSupportCount={
          isCloudAdmin ? getTotalUnreadSupportCount(adminThreads) : 0
        }
        unreadSupportCount={
          !isVerifiedSession || isCloudAdmin || activeRoute === 'chat'
            ? 0
            : countUnreadAdminSupportMessages(
                subscriberChatMessages,
                supportChatLastReadMillis
              ) + supportInboxNotices.filter((n) => !n.isRead).length
        }
        onOpenLogin={() => {
          setProfileAuthMode('login');
          setProfileAuthModeSignal((n) => n + 1);
          setActiveRoute('profile');
          scrollToTopInstant();
        }}
        siteName={config.siteName}
        logoDataUrl={config.logoDataUrl}
        isConsumptionLocked={sectionLock.isLocked}
      />

      <PortalOverlaysHost
        config={config}
        isVerifiedSession={isVerifiedSession}
        isCloudAdmin={isCloudAdmin}
        localActorUid={localActorUid}
        adminEmail={firebaseUser?.email ?? userProfile?.email ?? ''}
        themeMode={themeMode}
        onToggleThemeMode={onToggleThemeMode}
        qrModalOpen={qrModalOpen}
        onCloseQrModal={() => setQrModalOpen(false)}
        onQrVoucherDetected={handleQrVoucherDetected}
        sideDrawerOpen={sideDrawerOpen}
        onCloseSideDrawer={() => setSideDrawerOpen(false)}
        onOpenSheet={setActiveSheet}
        onOpenUsageRoute={() => {
          setConsumptionSubTab('all');
          setConsumptionSubTabSignal((n) => n + 1);
          setActiveRoute('usage-analytics');
          scrollToTopInstant();
        }}
        onOpenProfile={() => {
          setActiveRoute('profile');
          scrollToTopInstant();
        }}
        onOpenOnboardingGuide={() => openOnboardingGuide({ firstTime: false })}
        onLogout={async () => {
          await logoutAccount();
          setActiveRoute('home');
        }}
        onboardingGuideOpen={onboardingGuideOpen}
        onboardingIsFirstTime={onboardingIsFirstTime}
        onboardingUserName={onboardingTargetName || resolvedAccountName || ''}
        onCloseOnboardingGuide={closeOnboardingGuide}
        activeSheet={activeSheet}
        onCloseSheet={() => setActiveSheet(null)}
        giftBoxModalOpen={giftBoxModalOpen}
        onCloseGiftBox={() => setGiftBoxModalOpen(false)}
        customerMyPrizes={customerMyPrizes}
        onSoftDeleteGift={handleSoftDeleteCustomerGift}
        onRefreshGiftBox={refreshCustomerGiftBox}
        onUseGiftCode={handleUseGiftCodeForLogin}
        isRefreshingGiftBox={isRefreshingGiftBox}
        rejectedVoucherNotice={rejectedVoucherNotice}
        onDismissRejectedNotice={(report) => {
          setRejectedVoucherNotice(null);
          void archiveRejectedReportToPhone(report);
        }}
        activeMultiUseAlert={activeMultiUseAlert}
        isMultiUseBusy={isMultiUseBusy}
        onMultiUseAction={handleOwnerAlertAction}
      />

      {diagnosticsModalOpen && (
        <Suspense fallback={null}>
          <ConnectionDiagnosticsModal
            isOpen={diagnosticsModalOpen}
            onClose={() => setDiagnosticsModalOpen(false)}
            isVoucherLoggedIn={session.loggedIn}
            onOpenFirewall={() => {
              setConsumptionSubTab('apps');
              setConsumptionSubTabSignal((n) => n + 1);
              setActiveRoute('usage-analytics');
              scrollToTopInstant();
            }}
            onOpenSupport={
              isVerifiedSession && !isCloudAdmin
                ? () => {
                    setActiveRoute('chat');
                    scrollToTopInstant();
                  }
                : undefined
            }
            onRecheckPortal={handleRecheckCaptivePortalValidation}
          />
        </Suspense>
      )}
    </div>
  );
}
