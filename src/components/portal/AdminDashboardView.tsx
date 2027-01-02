import { Suspense, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  BellRing,
  Crown,
  Database,
  Gauge,
  KeyRound,
  Layers,
  LayoutDashboard,
  Loader2,
  MapPin,
  Megaphone,
  MessageSquare,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Star,
  Trophy,
  Users,
} from 'lucide-react';
import { AndroidBridge } from '../../utils/androidBridge';
import { DEFAULT_HOTSPOT_CONFIG } from '../../data/defaultConfig';
import type { HotspotConfig, PackageItem } from '../../types/hotspot';
import {
  countUnreadNotificationLog,
  type AdminNotificationLogEntry,
  type AdminSectionUnseenCounts,
} from '../../utils/adminSectionAlertsLogic';
import {
  countTotalDropdownItems,
  type PortalDropdownContentConfig,
} from '../../utils/dropdownContentLogic';
import {
  applyCanonicalCustomerNamesToPrizes,
  applyCanonicalCustomerNamesToThreads,
  applyCanonicalCustomerNamesToVoucherUsages,
  applyCanonicalCustomerNamesToWeeklyArchives,
  applyCanonicalCustomerNamesToWeeklyDeliveries,
  applyCanonicalCustomerNamesToWeeklyPrizeCodes,
  applyCanonicalCustomerNamesToWinners,
  buildCustomerNameMap,
  resolveCanonicalWeeklyShowcase,
} from '../../utils/customerNameSyncLogic';
import type { PortalMediaConfig } from '../../utils/portalMediaLogic';
import type {
  AdAnalyticsPeriod,
  AdAnalyticsSummary,
  AdCampaign,
  AdCampaignInput,
  AdDailyStatRecord,
  AdminCustomerRecord,
  AdminSupportThread,
  AdminTabSection,
  CustomerVoucherUsageRecord,
  DbOperationLogEntry,
  DbSizeHistoryPoint,
  GameWinnerRecord,
  LegacyMigrationCounts,
  LegacyMigrationSummary,
  LocalDbSizeSummary,
  PrizePoolCategory,
  PrizeVoucherRecord,
  PrizeVoucherStatus,
  RelayMonitorSummary,
  UsedVoucherRecord,
  WeeklyCompetitionResetState,
  WeeklyPrizeCodeRecord,
  WeeklyTopConsumerArchiveRecord,
  WeeklyWinnerDeliveryRecord,
  WeeklyWinnerRewardConfig,
  WeeklyWinnerShowcaseConfig,
  WheelDeliveryStatus,
  WheelGovernanceConfig,
} from '../../types/nitroFeatures';
import {
  ADMIN_SECTION_TITLE_MAP,
  computeAdminControlHubMetrics,
} from '../../utils/adminControlHubLogic';
import { computeAdminPriorityAlerts } from '../../utils/predictiveIntelligenceLogic';
import { computeAdminDashboardKpis } from '../../utils/adminHubLogic';
import { getTotalUnreadSupportCount } from '../../utils/adminManagementLogic';
import {
  computeWeeklyTopConsumers,
  getAdenWeekWindowForMillis,
} from '../../utils/topConsumersLogic';
import { lazyWithRetry } from '../../utils/lazyWithRetry';
import { scheduleIdlePrefetch } from '../../utils/sectionPreloadLogic';
import { loadAllLocalCustomerAppUsageRecords } from '../../services/customerAppUsageService';
import { aggregateGeneralAppConsumption } from '../../utils/customerAppUsageLogic';
import { isAdminAccountRecord } from '../../utils/adminHubLogic';
import { AdminControlHub } from './admin/AdminControlHub';

// Lazy-loaded Admin sections (keeps Admin Control Hub & Leaflet map decoupled for instant opening)
const AdminAdsControlSection = lazyWithRetry(() =>
  import('./admin/AdminAdsControlSection').then((m) => ({
    default: m.AdminAdsControlSection,
  }))
);
const AdminCustomersSection = lazyWithRetry(() =>
  import('./admin/AdminCustomersSection').then((m) => ({
    default: m.AdminCustomersSection,
  }))
);
const AdminDatabaseControlSection = lazyWithRetry(() =>
  import('./admin/AdminDatabaseControlSection').then((m) => ({
    default: m.AdminDatabaseControlSection,
  }))
);
const AdminDeviceLocationsSection = lazyWithRetry(() =>
  import('./admin/AdminDeviceLocationsSection').then((m) => ({
    default: m.AdminDeviceLocationsSection,
  }))
);
const AdminDropdownContentSection = lazyWithRetry(() =>
  import('./admin/AdminDropdownContentSection').then((m) => ({
    default: m.AdminDropdownContentSection,
  }))
);
const AdminInboxSection = lazyWithRetry(() =>
  import('./admin/AdminInboxSection').then((m) => ({
    default: m.AdminInboxSection,
  }))
);
const AdminNotificationsSection = lazyWithRetry(() =>
  import('./admin/AdminNotificationsSection').then((m) => ({
    default: m.AdminNotificationsSection,
  }))
);
const AdminPrizeInventorySection = lazyWithRetry(() =>
  import('./admin/AdminPrizeInventorySection').then((m) => ({
    default: m.AdminPrizeInventorySection,
  }))
);
const AdminSpeedControlSection = lazyWithRetry(() =>
  import('./admin/AdminSpeedControlSection').then((m) => ({
    default: m.AdminSpeedControlSection,
  }))
);
const AdminTopConsumersSection = lazyWithRetry(() =>
  import('./admin/AdminTopConsumersSection').then((m) => ({
    default: m.AdminTopConsumersSection,
  }))
);
const AdminGeneralConsumptionSection = lazyWithRetry(() =>
  import('./admin/AdminGeneralConsumptionSection').then((m) => ({
    default: m.AdminGeneralConsumptionSection,
  }))
);
const AdminWheelControlSection = lazyWithRetry(() =>
  import('./admin/AdminWheelControlSection').then((m) => ({
    default: m.AdminWheelControlSection,
  }))
);
const AdminWheelWinnersSection = lazyWithRetry(() =>
  import('./admin/AdminWheelWinnersSection').then((m) => ({
    default: m.AdminWheelWinnersSection,
  }))
);
const AdminNotificationsPanel = lazyWithRetry(() =>
  import('../AdminNotificationsPanel').then((m) => ({
    default: m.AdminNotificationsPanel,
  }))
);

export function preloadAdminSectionChunk(section: AdminTabSection): void {
  switch (section) {
    case 'notifications':
      void AdminNotificationsPanel.preload();
      void AdminNotificationsSection.preload();
      break;
    case 'customers':
      void AdminCustomersSection.preload();
      break;
    case 'device-locations':
      void AdminDeviceLocationsSection.preload();
      break;
    case 'top-consumers':
      void AdminTopConsumersSection.preload();
      break;
    case 'general-consumption':
      void AdminGeneralConsumptionSection.preload();
      break;
    case 'wheel-winners':
      void AdminWheelWinnersSection.preload();
      break;
    case 'wheel-control':
      void AdminWheelControlSection.preload();
      break;
    case 'prize-inventory':
      void AdminPrizeInventorySection.preload();
      break;
    case 'inbox':
      void AdminInboxSection.preload();
      break;
    case 'ads-control':
      void AdminAdsControlSection.preload();
      break;
    case 'dropdown-content':
      void AdminDropdownContentSection.preload();
      break;
    case 'speed-control':
      void AdminSpeedControlSection.preload();
      break;
    case 'database-control':
      void AdminDatabaseControlSection.preload();
      break;
  }
}

function AdminSectionInlineFallback({ label }: { label: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className="rounded-[22px] hud-glass-panel nn-surface-smoked p-5 space-y-3.5 overflow-hidden"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="h-4 w-36 rounded-md hud-skeleton" />
        <div className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-600 dark:text-slate-300">
          <Loader2 className="w-3.5 h-3.5 animate-spin text-purple-600 dark:text-[#C084FC]" />
          <span>جاري فتح {label}...</span>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2.5">
        <div className="h-16 rounded-2xl hud-skeleton" />
        <div className="h-16 rounded-2xl hud-skeleton" />
      </div>
      <div className="h-24 rounded-2xl hud-skeleton" />
    </div>
  );
}

interface AdminDashboardViewProps {
  activeSection: AdminTabSection;
  hubViewMode?: 'hub' | 'section';
  pinnedSections?: AdminTabSection[];
  unseenCounts?: AdminSectionUnseenCounts;
  notificationLog?: AdminNotificationLogEntry[];
  onMarkNotificationRead?: (entryId: string) => void;
  onMarkAllNotificationsRead?: () => void;
  onResetNotifications?: () => void;
  onSelectSection?: (section: AdminTabSection) => void;
  onTogglePinSection?: (section: AdminTabSection) => void;
  onReturnToHub?: () => void;
  isCloudAdmin: boolean;
  onBack: () => void;
  // Customers & Local Sync Hub props
  customers: AdminCustomerRecord[];
  customerVoucherUsages?: CustomerVoucherUsageRecord[];
  onMessageCustomer?: (customer: AdminCustomerRecord) => Promise<void> | void;
  pendingSyncCount: number;
  onUpdateCustomer: (
    uid: string,
    updates: {
      fullName: string;
      email: string;
      phone: string;
      role: 'user' | 'admin';
      remainingAttempts: number;
    }
  ) => Promise<void> | void;
  onDisableCustomer: (uid: string) => Promise<void> | void;
  onPermanentDeleteCustomer: (uid: string) => Promise<void> | void;
  // Wheel Winners props
  winners: GameWinnerRecord[];
  onUpdateWinnerDeliveryStatus: (
    winId: string,
    status: WheelDeliveryStatus
  ) => Promise<void> | void;
  onRevealPrizeCode?: (prizeVoucherId: string) => Promise<string | null>;
  onDeleteWinners?: (ids: string[]) => Promise<void>;
  // Encrypted Prize Inventory props
  prizes: PrizeVoucherRecord[];
  onBulkAddPrizes: (
    validCodes: string[],
    prizeProfile: string,
    prizeCategory: PrizePoolCategory
  ) => Promise<void>;
  onUpdatePrizeStatus: (
    id: string,
    nextStatus: PrizeVoucherStatus
  ) => Promise<void>;
  onDeletePrizes?: (ids: string[]) => Promise<void>;
  // Inbox props
  threads: AdminSupportThread[];
  selectedChatTarget?: {
    uid: string;
    userName: string;
    userPhone: string;
  } | null;
  onClearChatTarget?: () => void;
  onSelectThread: (uid: string) => void;
  onUpdateThreadStatus: (
    uid: string,
    status: 'OPEN' | 'RESOLVED' | 'PENDING_SYNC'
  ) => Promise<void> | void;
  onSetThreadHidden?: (params: {
    uid: string;
    isHidden: boolean;
    userName?: string;
    userPhone?: string;
  }) => Promise<void> | void;
  onSendAdminReply: (params: {
    customerUid: string;
    customerName: string;
    customerPhone: string;
    text: string;
    media?: {
      mediaType: 'IMAGE' | 'AUDIO';
      mediaDataUrl: string;
      mediaMimeType: string;
      mediaDurationSeconds?: number;
      mediaFileName?: string;
    } | null;
  }) => Promise<void> | void;
  // Hybrid Sync & Database Control props
  onSyncAllCustomersNow?: () => Promise<void> | void;
  isSyncingCustomers?: boolean;
  dbSizeSummary: LocalDbSizeSummary | null;
  dbSizeHistory: DbSizeHistoryPoint[];
  dbOpsLogs: DbOperationLogEntry[];
  relaySummary: RelayMonitorSummary | null;
  activeResetEpoch: number;
  isDbControlBusy: boolean;
  onRefreshDbMetrics: () => Promise<void>;
  onManualCleanup25Percent: () => Promise<void>;
  onCleanupRelayDocs: () => Promise<void>;
  onUpdateRelayTtlHours: (hours: number) => Promise<void>;
  onCreateEncryptedBackup: (passphrase: string) => Promise<{
    fileContent: string;
    fileName: string;
    sizeBytes: number;
  }>;
  onRestoreEncryptedBackup: (
    rawContent: string,
    passphrase: string
  ) => Promise<{
    restoredCustomers: number;
    restoredVouchers: number;
    restoredWinners: number;
    restoredMessages: number;
  }>;
  onVerifyMtPassword: (
    password: string
  ) => Promise<{ ok: true } | { ok: false; error: string }>;
  onExecuteMasterReset: () => Promise<void>;
  onInspectLegacyCounts: () => Promise<LegacyMigrationCounts>;
  onRunLegacyMigration: () => Promise<LegacyMigrationSummary>;
  onCleanupLegacyFirestore: () => Promise<{ deletedDocsCount: number }>;
  // Advertising & Analytics props
  ads: AdCampaign[];
  adStats: AdDailyStatRecord[];
  adAnalytics: AdAnalyticsSummary | null;
  adAnalyticsPeriod: AdAnalyticsPeriod;
  onChangeAdAnalyticsPeriod: (period: AdAnalyticsPeriod) => void;
  onRefreshAdAnalytics: () => Promise<void>;
  onSaveAd: (
    input: AdCampaignInput,
    existingAd: AdCampaign | null,
    onUploadProgress?: (percent: number) => void
  ) => Promise<void>;
  onToggleAdEnabled: (ad: AdCampaign, isEnabled: boolean) => Promise<void>;
  onArchiveAd: (ad: AdCampaign, isArchived: boolean) => Promise<void>;
  onDeleteAd: (ad: AdCampaign) => Promise<void>;
  portalMedia?: PortalMediaConfig;
  onSavePortalMedia?: (next: PortalMediaConfig) => Promise<void>;
  onUploadPortalMediaFile?: (
    file: File,
    kind: 'slider',
    onProgress?: (percent: number) => void
  ) => Promise<string>;
  // Luck Wheel Governance props
  wheelGovernance: WheelGovernanceConfig;
  packages: PackageItem[];
  usedVouchers: UsedVoucherRecord[];
  onSaveWheelGovernance: (next: WheelGovernanceConfig) => Promise<void>;
  // Dropdown Menu Content Editor props
  portalConfig?: HotspotConfig;
  onSaveDropdownContent?: (nextContent: PortalDropdownContentConfig) => Promise<void>;
  // Top Consumers & Weekly Winner Archive props
  weeklyArchives?: WeeklyTopConsumerArchiveRecord[];
  topConsumersLastUpdatedAtMillis?: number | null;
  onRefreshTopConsumers?: () => Promise<void> | void;
  onApplyWeeklyArchiveCorrection?: (
    archived: WeeklyTopConsumerArchiveRecord,
    reason: string
  ) => Promise<void>;
  weeklyShowcase?: WeeklyWinnerShowcaseConfig;
  weeklyRewardConfig?: WeeklyWinnerRewardConfig;
  weeklyCompetitionReset?: WeeklyCompetitionResetState;
  weeklyPrizeCodes?: WeeklyPrizeCodeRecord[];
  weeklyDeliveries?: WeeklyWinnerDeliveryRecord[];
  onToggleHomeWinnerVisibility?: (nextVisible: boolean) => Promise<void> | void;
  onSaveWeeklyRewardConfig?: (next: {
    autoSendEnabled: boolean;
    giftLabel: string;
    messageTemplate: string;
  }) => Promise<void> | void;
  onAddWeeklyPrizeCodes?: (
    rawText: string,
    label: string
  ) => Promise<{ addedCount: number; duplicateCount: number; invalidLines: string[] }>;
  onDeleteWeeklyPrizeCode?: (codeId: string) => Promise<void> | void;
  onSendWeeklyPrizeNow?: (
    archive: WeeklyTopConsumerArchiveRecord
  ) => Promise<{ sentCount: number; outOfStockCount: number }>;
  onAnnounceWeeklyWinnerAndResetContestants?: () => Promise<{
    ok: boolean;
    winnerNames: string[];
    resetAtMillis: number;
  }>;
  onCheckForUpdates?: () => Promise<void> | void;
  isCheckingForUpdates?: boolean;
  updateCheckFeedback?: string | null;
  adminDisplayName?: string;
}

const ADMIN_SECTION_META: Record<
  AdminTabSection,
  {
    label: string;
    Icon: typeof Users;
  }
> = {
  notifications: { label: ADMIN_SECTION_TITLE_MAP.notifications, Icon: BellRing },
  customers: { label: ADMIN_SECTION_TITLE_MAP.customers, Icon: Users },
  'device-locations': {
    label: ADMIN_SECTION_TITLE_MAP['device-locations'],
    Icon: MapPin,
  },
  'top-consumers': {
    label: ADMIN_SECTION_TITLE_MAP['top-consumers'],
    Icon: Crown,
  },
  'general-consumption': {
    label: ADMIN_SECTION_TITLE_MAP['general-consumption'],
    Icon: BarChart3,
  },
  'wheel-winners': { label: ADMIN_SECTION_TITLE_MAP['wheel-winners'], Icon: Trophy },
  'wheel-control': {
    label: ADMIN_SECTION_TITLE_MAP['wheel-control'],
    Icon: SlidersHorizontal,
  },
  'prize-inventory': { label: ADMIN_SECTION_TITLE_MAP['prize-inventory'], Icon: KeyRound },
  inbox: { label: ADMIN_SECTION_TITLE_MAP.inbox, Icon: MessageSquare },
  'ads-control': { label: ADMIN_SECTION_TITLE_MAP['ads-control'], Icon: Megaphone },
  'dropdown-content': {
    label: ADMIN_SECTION_TITLE_MAP['dropdown-content'],
    Icon: Layers,
  },
  'speed-control': {
    label: ADMIN_SECTION_TITLE_MAP['speed-control'],
    Icon: Gauge,
  },
  'database-control': {
    label: ADMIN_SECTION_TITLE_MAP['database-control'],
    Icon: Database,
  },
};

export function AdminDashboardView({
  activeSection,
  hubViewMode = 'hub',
  pinnedSections = [],
  unseenCounts,
  notificationLog = [],
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
  onResetNotifications,
  onSelectSection,
  onTogglePinSection,
  onReturnToHub,
  isCloudAdmin,
  adminDisplayName,
  onBack,
  customers,
  customerVoucherUsages,
  onMessageCustomer,
  pendingSyncCount,
  onUpdateCustomer,
  onDisableCustomer,
  onPermanentDeleteCustomer,
  winners,
  onUpdateWinnerDeliveryStatus,
  onRevealPrizeCode,
  onDeleteWinners,
  prizes,
  onBulkAddPrizes,
  onUpdatePrizeStatus,
  onDeletePrizes,
  threads,
  selectedChatTarget,
  onClearChatTarget,
  onSelectThread,
  onUpdateThreadStatus,
  onSetThreadHidden,
  onSendAdminReply,
  onSyncAllCustomersNow,
  isSyncingCustomers,
  dbSizeSummary,
  dbSizeHistory,
  dbOpsLogs,
  relaySummary,
  activeResetEpoch,
  isDbControlBusy,
  onRefreshDbMetrics,
  onManualCleanup25Percent,
  onCleanupRelayDocs,
  onUpdateRelayTtlHours,
  onCreateEncryptedBackup,
  onRestoreEncryptedBackup,
  onVerifyMtPassword,
  onExecuteMasterReset,
  onInspectLegacyCounts,
  onRunLegacyMigration,
  onCleanupLegacyFirestore,
  ads,
  adStats,
  adAnalytics,
  adAnalyticsPeriod,
  onChangeAdAnalyticsPeriod,
  onRefreshAdAnalytics,
  onSaveAd,
  onToggleAdEnabled,
  onArchiveAd,
  onDeleteAd,
  portalMedia,
  onSavePortalMedia,
  onUploadPortalMediaFile,
  wheelGovernance,
  packages,
  usedVouchers,
  onSaveWheelGovernance,
  portalConfig,
  onSaveDropdownContent,
  weeklyArchives = [],
  topConsumersLastUpdatedAtMillis = null,
  onRefreshTopConsumers,
  onApplyWeeklyArchiveCorrection,
  weeklyShowcase,
  weeklyRewardConfig,
  weeklyCompetitionReset,
  weeklyPrizeCodes,
  weeklyDeliveries,
  onToggleHomeWinnerVisibility,
  onSaveWeeklyRewardConfig,
  onAddWeeklyPrizeCodes,
  onDeleteWeeklyPrizeCode,
  onSendWeeklyPrizeNow,
  onAnnounceWeeklyWinnerAndResetContestants,
  onCheckForUpdates,
  isCheckingForUpdates = false,
  updateCheckFeedback = null,
}: AdminDashboardViewProps) {
  const isSectionView = hubViewMode === 'section';
  const needsHubMetrics = !isSectionView || activeSection === 'notifications';
  const effectivePortalConfig = portalConfig ?? DEFAULT_HOTSPOT_CONFIG;

  const customerNameByUid = useMemo(
    () => buildCustomerNameMap(customers),
    [customers]
  );
  const resolvedThreads = useMemo(
    () => applyCanonicalCustomerNamesToThreads(threads, customerNameByUid),
    [threads, customerNameByUid]
  );
  const resolvedWinners = useMemo(
    () => applyCanonicalCustomerNamesToWinners(winners, customerNameByUid),
    [winners, customerNameByUid]
  );
  const resolvedPrizes = useMemo(
    () => applyCanonicalCustomerNamesToPrizes(prizes, customerNameByUid),
    [prizes, customerNameByUid]
  );
  const resolvedCustomerVoucherUsages = useMemo(
    () =>
      applyCanonicalCustomerNamesToVoucherUsages(
        customerVoucherUsages ?? [],
        customerNameByUid
      ),
    [customerVoucherUsages, customerNameByUid]
  );
  const resolvedWeeklyArchives = useMemo(
    () =>
      applyCanonicalCustomerNamesToWeeklyArchives(
        weeklyArchives,
        customerNameByUid
      ),
    [weeklyArchives, customerNameByUid]
  );
  const resolvedWeeklyDeliveries = useMemo(
    () =>
      weeklyDeliveries
        ? applyCanonicalCustomerNamesToWeeklyDeliveries(
            weeklyDeliveries,
            customerNameByUid
          )
        : undefined,
    [weeklyDeliveries, customerNameByUid]
  );
  const resolvedWeeklyPrizeCodes = useMemo(
    () =>
      weeklyPrizeCodes
        ? applyCanonicalCustomerNamesToWeeklyPrizeCodes(
            weeklyPrizeCodes,
            customerNameByUid
          )
        : undefined,
    [weeklyPrizeCodes, customerNameByUid]
  );
  const resolvedWeeklyShowcase = useMemo(
    () =>
      weeklyShowcase
        ? resolveCanonicalWeeklyShowcase(weeklyShowcase, resolvedWeeklyArchives)
        : undefined,
    [weeklyShowcase, resolvedWeeklyArchives]
  );

  const unreadCount = useMemo(
    () => getTotalUnreadSupportCount(resolvedThreads),
    [resolvedThreads]
  );

  // Idle-warm pinned & most-used admin section chunks right after the Control Hub paints
  const pinnedKey = pinnedSections.join(',');
  useEffect(() => {
    if (!isCloudAdmin || isSectionView) return;
    const targets: AdminTabSection[] = Array.from(
      new Set<AdminTabSection>([
        ...pinnedSections,
        'inbox',
        'customers',
        'notifications',
      ])
    ).slice(0, 5);
    return scheduleIdlePrefetch(
      targets.map((sec) => () => preloadAdminSectionChunk(sec)),
      { initialDelayMs: 250, stepDelayMs: 120 }
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isCloudAdmin, isSectionView, pinnedKey]);

  const kpis = useMemo(() => {
    if (isSectionView) {
      return {
        totalCustomers: 0,
        syncedCustomers: 0,
        pendingSyncCustomers: 0,
        availablePrizes: 0,
        distributedPrizes: 0,
        wheelWinnersCount: 0,
        unreadSupportCount: unreadCount,
      };
    }
    return computeAdminDashboardKpis({
      customers,
      prizes,
      winners,
      threads,
    });
  }, [isSectionView, customers, prizes, winners, threads, unreadCount]);

  const activeWeekTopCount = useMemo(() => {
    if (!needsHubMetrics) return 0;
    return computeWeeklyTopConsumers({
      window: getAdenWeekWindowForMillis(Date.now()),
      customers,
      customerVoucherUsages: customerVoucherUsages ?? [],
      competitionReset: weeklyCompetitionReset,
    }).top10.length;
  }, [needsHubMetrics, customers, customerVoucherUsages, weeklyCompetitionReset]);

  const unreadNotificationsCount = useMemo(() => {
    if (!needsHubMetrics) return 0;
    return countUnreadNotificationLog(notificationLog);
  }, [needsHubMetrics, notificationLog]);

  const [wifiDevicesSummary, setWifiDevicesSummary] = useState<{
    totalDevices: number;
    mappedDevices: number;
    crowdedDevicesCount?: number;
  }>({ totalDevices: 0, mappedDevices: 0, crowdedDevicesCount: 0 });
  const [generalConsumptionSummary, setGeneralConsumptionSummary] = useState<{
    appsCount: number;
    customersCount: number;
  }>({ appsCount: 0, customersCount: 0 });

  useEffect(() => {
    if (!needsHubMetrics || !isCloudAdmin) return;
    let cancelled = false;
    void loadAllLocalCustomerAppUsageRecords()
      .then((recordsMap) => {
        if (cancelled) return;
        const excludedUids = new Set<string>();
        for (const c of customers) {
          if (c.isDeleted || isAdminAccountRecord(c)) excludedUids.add(c.uid);
        }
        const agg = aggregateGeneralAppConsumption({
          records: Object.values(recordsMap),
          period: 'last7Days',
          excludedUids,
          limit: 10,
        });
        setGeneralConsumptionSummary({
          appsCount: agg.topApps.length,
          customersCount: agg.reportingCustomersCount,
        });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [needsHubMetrics, isCloudAdmin, customers]);

  const [focusedCustomerRequest, setFocusedCustomerRequest] = useState<{
    uid: string;
    token: number;
  } | null>(null);
  const [openHiddenModalToken, setOpenHiddenModalToken] = useState(0);
  const [bannerTapTimes, setBannerTapTimes] = useState<number[]>([]);

  const hubMetrics = useMemo(() => {
    if (!needsHubMetrics) return null;
    return computeAdminControlHubMetrics({
      unreadNotificationsCount,
      totalNotificationsCount: notificationLog.length,
      customers,
      wifiDevicesCount: wifiDevicesSummary.totalDevices,
      mappedWifiDevicesCount: wifiDevicesSummary.mappedDevices,
      topConsumersCount: activeWeekTopCount,
      weeklyArchivesCount: weeklyArchives.filter((a) => a.status === 'FINALIZED').length,
      generalConsumptionAppsCount: generalConsumptionSummary.appsCount,
      generalConsumptionCustomersCount: generalConsumptionSummary.customersCount,
      winners,
      wheelGovernance,
      prizes,
      threads,
      adsCount: ads.length,
      dropdownItemsCount: countTotalDropdownItems(effectivePortalConfig),
      speedOptionsCount: effectivePortalConfig.speedOptions.length,
      visibleSpeedOptionsCount: effectivePortalConfig.speedOptions.filter(
        (opt) => opt.visible
      ).length,
      pendingSyncCount,
    });
  }, [
    needsHubMetrics,
    unreadNotificationsCount,
    notificationLog.length,
    customers,
    wifiDevicesSummary.totalDevices,
    wifiDevicesSummary.mappedDevices,
    activeWeekTopCount,
    weeklyArchives,
    generalConsumptionSummary.appsCount,
    generalConsumptionSummary.customersCount,
    winners,
    wheelGovernance,
    prizes,
    threads,
    ads.length,
    effectivePortalConfig,
    pendingSyncCount,
  ]);

  const priorityAlerts = useMemo(() => {
    if (!needsHubMetrics || !hubMetrics) return [];
    return computeAdminPriorityAlerts({
      metrics: hubMetrics,
      prizes,
      wifiDevicesSummary,
    });
  }, [needsHubMetrics, hubMetrics, prizes, wifiDevicesSummary]);

  if (!isCloudAdmin) {
    return (
      <div
        data-testid="admin-unauthorized-guard"
        className="relative rounded-[24px] hud-glass-panel nn-surface-smoked p-6 text-center space-y-4 overflow-hidden"
      >
        <span aria-hidden="true" className="nn-hairline-top-gold" />
        <div className="w-12 h-12 mx-auto rounded-2xl bg-rose-500/14 dark:bg-rose-500/20 border border-rose-500/35 dark:border-rose-400/40 flex items-center justify-center text-rose-700 dark:text-rose-300">
          <ShieldCheck className="w-6 h-6" />
        </div>
        <div className="space-y-1">
          <h2 className="text-base font-black text-slate-900 dark:text-[#F4F6FA]">
            صلاحية غير متوفرة
          </h2>
          <p className="text-xs text-slate-600 dark:text-[#9AA5BC] leading-relaxed">
            لوحة الإدارة وبيانات المشتركين ومخزون الجوائز مخصصة حصرياً لحساب الإدارة العليا الموثق (MT).
          </p>
        </div>
        <button
          type="button"
          onClick={onBack}
          className="min-h-[44px] inline-flex items-center gap-1.5 px-5 py-2 rounded-xl nn-btn-secondary text-xs font-bold text-slate-800 dark:text-[#D9E0EC] cursor-pointer"
        >
          <ArrowRight className="w-4 h-4" />
          <span>العودة للرئيسية</span>
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4" data-testid="admin-dashboard-view">
      {/* MT Super Admin Header */}
      <div className="relative rounded-[24px] hud-glass-panel nn-admin-canopy p-4 sm:p-5 flex items-center justify-between gap-3 overflow-hidden">
        <span aria-hidden="true" className="nn-hairline-top-gold" />
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-11 h-11 rounded-2xl bg-amber-500/12 dark:bg-[#D4B274]/14 border border-amber-500/40 dark:border-[#D4B274]/42 flex items-center justify-center text-amber-700 dark:text-[#E8CFA0] font-black text-sm shrink-0">
            <LayoutDashboard className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <span className="nn-eyebrow text-[9.5px] text-amber-700 dark:text-[#D4B274] block">
              MT EXECUTIVE · NETWORK COMMAND
            </span>
            <h2 className="text-sm sm:text-base font-black text-slate-900 dark:text-[#F4F6FA] truncate">
              لوحة التحكم الرئيسية · MT
            </h2>
            <p className="text-[11px] text-slate-600 dark:text-[#9AA5BC] truncate">
              إدارة العملاء، الفائزين، إعدادات بطائق نيترو، الجوائز، الدعم، والقاعدة
            </p>
          </div>
        </div>

        <button
          type="button"
          data-testid={isSectionView ? 'admin-back-to-hub-btn' : 'admin-back-to-home-btn'}
          onClick={() => {
            if (isSectionView && onReturnToHub) {
              onReturnToHub();
            } else {
              onBack();
            }
          }}
          className="min-h-[42px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl nn-header-chip text-xs font-bold text-slate-800 dark:text-[#E8CFA0] cursor-pointer whitespace-nowrap shrink-0"
        >
          <ArrowRight className="w-4 h-4 ltr:rotate-180" />
          <span>{isSectionView ? 'لوحة التحكم' : 'رجوع'}</span>
        </button>
      </div>

      {!isSectionView ? (
        <div className="space-y-4">
          {/* Top KPI Summary Strip */}
          <div
            data-testid="admin-kpi-strip"
            className="grid grid-cols-2 sm:grid-cols-4 gap-2.5"
          >
            <div className="rounded-2xl nn-surface-midnight p-3.5 space-y-1">
              <div className="text-[10px] font-bold text-slate-600 dark:text-[#9AA5BC]">إجمالي العملاء</div>
              <div className="text-lg font-black font-mono text-slate-900 dark:text-[#F4F6FA] tabular-nums">
                {kpis.totalCustomers}
              </div>
            </div>
            <div className="rounded-2xl nn-surface-midnight p-3.5 space-y-1">
              <div className="text-[10px] font-bold text-slate-600 dark:text-[#9AA5BC]">مُزامَن / معلق</div>
              <div className="text-lg font-black font-mono tabular-nums">
                <span className="text-emerald-700 dark:text-emerald-300">{kpis.syncedCustomers}</span>
                <span className="text-slate-400 dark:text-[#64748B]"> / </span>
                <span className="text-amber-700 dark:text-[#E8CFA0]">{kpis.pendingSyncCustomers}</span>
              </div>
            </div>
            <div className="rounded-2xl nn-surface-midnight p-3.5 space-y-1">
              <div className="text-[10px] font-bold text-slate-600 dark:text-[#9AA5BC]">كروت الجوائز المتاحة</div>
              <div className="text-lg font-black font-mono text-purple-700 dark:text-[#C084FC] tabular-nums">
                {kpis.availablePrizes}
              </div>
            </div>
            <div className="rounded-2xl nn-surface-midnight p-3.5 space-y-1">
              <div className="text-[10px] font-bold text-slate-600 dark:text-[#9AA5BC]">المصروفة / الفائزون</div>
              <div className="text-lg font-black font-mono tabular-nums">
                <span className="text-amber-700 dark:text-[#E8CFA0]">{kpis.distributedPrizes}</span>
                <span className="text-slate-400 dark:text-[#64748B]"> · </span>
                <span className="text-emerald-700 dark:text-emerald-300">{kpis.wheelWinnersCount}</span>
              </div>
            </div>
          </div>

          {hubMetrics && (
            <AdminControlHub
              metrics={hubMetrics}
              pinnedSections={pinnedSections}
              unseenCounts={unseenCounts}
              priorityAlerts={priorityAlerts}
              onSelectSection={(sec) => onSelectSection?.(sec)}
              onPreloadSection={preloadAdminSectionChunk}
              onTogglePinSection={onTogglePinSection}
            />
          )}

          {onCheckForUpdates && (
            <div
              data-testid="admin-ota-update-row"
              className="rounded-2xl nn-surface-midnight border border-slate-200/80 dark:border-white/[0.08] px-3.5 py-3 space-y-1.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-black text-slate-900 dark:text-[#F4F6FA]">
                    تحديثات تطبيق نيترو (الإدارة والعملاء)
                  </div>
                  <div
                    dir="ltr"
                    className="text-[11px] font-mono text-slate-500 dark:text-[#9AA5BC] text-right"
                  >
                    {AndroidBridge.getOtaVersion()}
                  </div>
                </div>
                <button
                  type="button"
                  data-testid="admin-check-updates-btn"
                  disabled={isCheckingForUpdates}
                  onClick={() => {
                    AndroidBridge.haptic('light');
                    void onCheckForUpdates();
                  }}
                  className="min-h-[38px] px-3 rounded-xl nn-header-chip text-xs font-black text-amber-800 dark:text-[#E8CFA0] inline-flex items-center gap-1.5 cursor-pointer shrink-0 disabled:opacity-60 whitespace-nowrap"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${isCheckingForUpdates ? 'animate-spin' : ''}`}
                  />
                  <span>{isCheckingForUpdates ? 'جاري الفحص...' : 'التحقق من التحديثات'}</span>
                </button>
              </div>
              {updateCheckFeedback && (
                <div
                  role="status"
                  data-testid="admin-update-feedback"
                  className="text-[11px] font-bold text-slate-600 dark:text-[#9AA5BC]"
                >
                  {updateCheckFeedback}
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {/* Active Section Banner */}
          {(() => {
            const meta = ADMIN_SECTION_META[activeSection];
            const ActiveIcon = meta.Icon;
            const isSectionPinned = pinnedSections.includes(activeSection);
            return (
              <div
                data-testid="admin-active-section-banner"
                className="relative rounded-2xl nn-surface-smoked border border-slate-200/80 dark:border-white/[0.08] px-3.5 py-2.5 flex items-center justify-between gap-2 overflow-hidden"
              >
                <span aria-hidden="true" className="nn-hairline-top-cyan" />
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-8 h-8 rounded-xl bg-purple-500/12 dark:bg-[#C084FC]/14 border border-purple-500/30 dark:border-[#C084FC]/35 flex items-center justify-center text-purple-700 dark:text-[#C084FC] shrink-0">
                    <ActiveIcon className="w-4 h-4" />
                  </span>
                  <span
                    onClick={() => {
                      if (activeSection !== 'inbox') return;
                      const now = Date.now();
                      const recent = bannerTapTimes.filter((t) => now - t <= 900);
                      const next = [...recent, now];
                      if (next.length >= 3) {
                        setBannerTapTimes([]);
                        setOpenHiddenModalToken((t) => t + 1);
                      } else {
                        setBannerTapTimes(next);
                      }
                    }}
                    className={`text-xs sm:text-sm font-black text-slate-900 dark:text-[#F4F6FA] truncate ${
                      activeSection === 'inbox' ? 'select-none cursor-default' : ''
                    }`}
                  >
                    {meta.label}
                  </span>
                  {activeSection === 'inbox' && unreadCount > 0 && (
                    <span className="min-w-[20px] h-[20px] px-1.5 rounded-full bg-amber-600 dark:bg-[#D4B274] text-white dark:text-[#151822] text-[10px] font-black flex items-center justify-center tabular-nums shrink-0">
                      {unreadCount}
                    </span>
                  )}
                </div>
                {onTogglePinSection && (
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      aria-pressed={isSectionPinned}
                      aria-label={
                        isSectionPinned
                          ? `إزالة ${meta.label} من المفضلة`
                          : `تثبيت ${meta.label} في القائمة السفلية`
                      }
                      data-testid="admin-section-header-star-btn"
                      onClick={() => onTogglePinSection(activeSection)}
                      className={`min-w-[36px] min-h-[34px] px-2 rounded-xl border inline-flex items-center justify-center cursor-pointer transition-colors ${
                        isSectionPinned
                          ? 'bg-amber-500/16 dark:bg-[#D4B274]/18 border-amber-500/40 dark:border-[#D4B274]/45 text-amber-600 dark:text-[#E8CFA0]'
                          : 'nn-header-chip text-slate-500 dark:text-[#94A3B8]'
                      }`}
                    >
                      <Star
                        className="w-3.5 h-3.5"
                        strokeWidth={2.2}
                        fill={isSectionPinned ? 'currentColor' : 'none'}
                      />
                    </button>
                  </div>
                )}
              </div>
            );
          })()}

          {/* Active Section (lazy-split per section with inline suspense fallback) */}
          <Suspense
            fallback={
              <AdminSectionInlineFallback
                label={ADMIN_SECTION_META[activeSection].label}
              />
            }
          >
          {activeSection === 'notifications' && (
            <div className="space-y-4">
              <AdminNotificationsPanel />
              <AdminNotificationsSection
                entries={notificationLog}
                priorityAlerts={priorityAlerts}
                unseenCounts={unseenCounts}
                onOpenSection={(sec) => onSelectSection?.(sec)}
                onMarkEntryRead={(entryId) => onMarkNotificationRead?.(entryId)}
                onMarkAllRead={() => onMarkAllNotificationsRead?.()}
                onResetAll={() => onResetNotifications?.()}
              />
            </div>
          )}

          {activeSection === 'customers' && (
            <AdminCustomersSection
              customers={customers}
              customerVoucherUsages={resolvedCustomerVoucherUsages}
              onMessageCustomer={onMessageCustomer}
              onUpdateCustomer={onUpdateCustomer}
              onDisableCustomer={onDisableCustomer}
              onPermanentDeleteCustomer={onPermanentDeleteCustomer}
              focusedCustomerRequest={focusedCustomerRequest}
              onClearFocusedCustomer={() => setFocusedCustomerRequest(null)}
              onOpenNotificationsForSegment={() => onSelectSection?.('notifications')}
            />
          )}

          {activeSection === 'device-locations' && (
            <AdminDeviceLocationsSection
              isCloudAdmin={isCloudAdmin}
              customers={customers}
              onIndexSummaryChange={setWifiDevicesSummary}
              onNavigateToCustomer={(customerId) => {
                setFocusedCustomerRequest({
                  uid: customerId,
                  token: Date.now(),
                });
                onSelectSection?.('customers');
              }}
            />
          )}

          {activeSection === 'top-consumers' && (
            <AdminTopConsumersSection
              customers={customers}
              customerVoucherUsages={resolvedCustomerVoucherUsages}
              weeklyArchives={resolvedWeeklyArchives}
              lastUpdatedAtMillis={topConsumersLastUpdatedAtMillis}
              isRefreshing={isSyncingCustomers}
              onRefreshSync={async () => {
                if (onRefreshTopConsumers) {
                  await onRefreshTopConsumers();
                } else if (onSyncAllCustomersNow) {
                  await onSyncAllCustomersNow();
                }
              }}
              onApplyAuditedCorrection={async (archived, reason) => {
                if (onApplyWeeklyArchiveCorrection) {
                  await onApplyWeeklyArchiveCorrection(archived, reason);
                }
              }}
              weeklyShowcase={resolvedWeeklyShowcase}
              weeklyRewardConfig={weeklyRewardConfig}
              weeklyCompetitionReset={weeklyCompetitionReset}
              weeklyPrizeCodes={resolvedWeeklyPrizeCodes}
              weeklyDeliveries={resolvedWeeklyDeliveries}
              onToggleHomeWinnerVisibility={onToggleHomeWinnerVisibility}
              onSaveWeeklyRewardConfig={onSaveWeeklyRewardConfig}
              onAddWeeklyPrizeCodes={onAddWeeklyPrizeCodes}
              onDeleteWeeklyPrizeCode={onDeleteWeeklyPrizeCode}
              onSendWeeklyPrizeNow={onSendWeeklyPrizeNow}
              onAnnounceWeeklyWinnerAndResetContestants={
                onAnnounceWeeklyWinnerAndResetContestants
              }
            />
          )}

          {activeSection === 'general-consumption' && (
            <AdminGeneralConsumptionSection
              customers={customers}
              onSummaryChange={setGeneralConsumptionSummary}
            />
          )}

          {activeSection === 'wheel-winners' && (
            <AdminWheelWinnersSection
              winners={resolvedWinners}
              onUpdateWinnerDeliveryStatus={onUpdateWinnerDeliveryStatus}
              onRevealPrizeCode={onRevealPrizeCode}
              onDeleteWinners={onDeleteWinners}
            />
          )}

          {activeSection === 'wheel-control' && (
            <AdminWheelControlSection
              governance={wheelGovernance}
              packages={packages}
              usedVouchers={usedVouchers}
              prizes={resolvedPrizes}
              onSaveGovernance={onSaveWheelGovernance}
            />
          )}

          {activeSection === 'prize-inventory' && (
            <AdminPrizeInventorySection
              prizes={resolvedPrizes}
              wheelGovernance={wheelGovernance}
              packages={packages}
              onSaveWheelGovernance={onSaveWheelGovernance}
              onBulkAddPrizes={onBulkAddPrizes}
              onUpdatePrizeStatus={onUpdatePrizeStatus}
              onDeletePrizes={onDeletePrizes}
            />
          )}

          {activeSection === 'inbox' && (
            <AdminInboxSection
              threads={resolvedThreads}
              customers={customers}
              adminDisplayName={adminDisplayName}
              selectedChatTarget={selectedChatTarget}
              openHiddenModalToken={openHiddenModalToken}
              onClearChatTarget={onClearChatTarget}
              onSelectThread={onSelectThread}
              onNavigateToCustomer={(customerId) => {
                setFocusedCustomerRequest({
                  uid: customerId,
                  token: Date.now(),
                });
                onSelectSection?.('customers');
              }}
              onSetThreadHidden={onSetThreadHidden}
              onUpdateThreadStatus={onUpdateThreadStatus}
              onSendReply={onSendAdminReply}
            />
          )}

          {activeSection === 'ads-control' && (
            <AdminAdsControlSection
              ads={ads}
              adStats={adStats}
              onSaveAd={onSaveAd}
              onToggleAdEnabled={onToggleAdEnabled}
              onArchiveAd={onArchiveAd}
              onDeleteAd={onDeleteAd}
              portalMedia={portalMedia}
              onSavePortalMedia={onSavePortalMedia}
              onUploadPortalMediaFile={onUploadPortalMediaFile}
            />
          )}

          {activeSection === 'dropdown-content' && (
            <AdminDropdownContentSection
              config={effectivePortalConfig}
              onSaveDropdownContent={async (nextContent) => {
                if (onSaveDropdownContent) {
                  await onSaveDropdownContent(nextContent);
                }
              }}
            />
          )}

          {activeSection === 'speed-control' && (
            <AdminSpeedControlSection
              config={effectivePortalConfig}
              onSaveDropdownContent={async (nextContent) => {
                if (onSaveDropdownContent) {
                  await onSaveDropdownContent(nextContent);
                }
              }}
            />
          )}

          {activeSection === 'database-control' && (
            <AdminDatabaseControlSection
              dbSizeSummary={dbSizeSummary}
              dbSizeHistory={dbSizeHistory}
              dbOpsLogs={dbOpsLogs}
              relaySummary={relaySummary}
              activeResetEpoch={activeResetEpoch}
              isBusy={isDbControlBusy}
              onRefreshMetrics={onRefreshDbMetrics}
              onManualCleanup25Percent={onManualCleanup25Percent}
              onCleanupRelayDocs={onCleanupRelayDocs}
              onUpdateRelayTtlHours={onUpdateRelayTtlHours}
              onCreateEncryptedBackup={onCreateEncryptedBackup}
              onRestoreEncryptedBackup={onRestoreEncryptedBackup}
              onVerifyMtPassword={onVerifyMtPassword}
              onExecuteMasterReset={onExecuteMasterReset}
              onInspectLegacyCounts={onInspectLegacyCounts}
              onRunLegacyMigration={onRunLegacyMigration}
              onCleanupLegacyFirestore={onCleanupLegacyFirestore}
              adAnalytics={adAnalytics}
              adAnalyticsPeriod={adAnalyticsPeriod}
              onChangeAdAnalyticsPeriod={onChangeAdAnalyticsPeriod}
              onRefreshAdAnalytics={onRefreshAdAnalytics}
            />
          )}
          </Suspense>
        </div>
      )}
    </div>
  );
}
