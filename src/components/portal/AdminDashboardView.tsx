import { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowRight,
  BellRing,
  CloudDownload,
  Crown,
  Database,
  KeyRound,
  Layers,
  LayoutDashboard,
  MapPin,
  Megaphone,
  MessageSquare,
  ShieldCheck,
  SlidersHorizontal,
  Star,
  Trophy,
  Users,
} from 'lucide-react';
import { DEFAULT_HOTSPOT_CONFIG } from '../../data/defaultConfig';
import type { HotspotConfig, NitroAppItem, PackageItem } from '../../types/hotspot';
import {
  countUnreadNotificationLog,
  type AdminNotificationLogEntry,
  type AdminSectionUnseenCounts,
} from '../../utils/adminSectionAlertsLogic';
import {
  countTotalDropdownItems,
  type PortalDropdownContentConfig,
} from '../../utils/dropdownContentLogic';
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
import { AdminAdsControlSection } from './admin/AdminAdsControlSection';
import { AdminControlHub } from './admin/AdminControlHub';
import { AdminCustomersSection } from './admin/AdminCustomersSection';
import { AdminDatabaseControlSection } from './admin/AdminDatabaseControlSection';
import { AdminDeviceLocationsSection } from './admin/AdminDeviceLocationsSection';
import { AdminDropdownContentSection } from './admin/AdminDropdownContentSection';
import { AdminInboxSection } from './admin/AdminInboxSection';
import { AdminNotificationsSection } from './admin/AdminNotificationsSection';
import { AdminPrizeInventorySection } from './admin/AdminPrizeInventorySection';
import { AdminTopConsumersSection } from './admin/AdminTopConsumersSection';
import { AdminWheelControlSection } from './admin/AdminWheelControlSection';
import { AdminWheelWinnersSection } from './admin/AdminWheelWinnersSection';
import { AdminUpdatesPanel } from '../AdminUpdatesPanel';
import { AdminNotificationsPanel } from '../AdminNotificationsPanel';
import { FootballAdminMiniPanel } from '../football/FootballAdminMiniPanel';
import {
  subscribeActiveUpdate,
  subscribeAppUpdates,
} from '../../services/updatesRepository';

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
  onMarkPendingSynced: () => Promise<void> | void;
  onExportSyncBundle: () => Promise<string>;
  onImportSyncBundle: (rawPacket: string) => Promise<void>;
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
  onSendAdminReply: (params: {
    customerUid: string;
    customerName: string;
    customerPhone: string;
    text: string;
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
  defaultAppsMeta?: NitroAppItem[];
  onSavePortalMedia?: (next: PortalMediaConfig) => Promise<void>;
  onUploadPortalMediaFile?: (
    file: File,
    kind: 'slider' | 'apk',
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
  'database-control': {
    label: ADMIN_SECTION_TITLE_MAP['database-control'],
    Icon: Database,
  },
  'ota-updates': {
    label: ADMIN_SECTION_TITLE_MAP['ota-updates'],
    Icon: CloudDownload,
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
  onBack,
  customers,
  customerVoucherUsages,
  onMessageCustomer,
  pendingSyncCount,
  onUpdateCustomer,
  onDisableCustomer,
  onPermanentDeleteCustomer,
  onMarkPendingSynced,
  onExportSyncBundle,
  onImportSyncBundle,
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
  defaultAppsMeta,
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
  weeklyPrizeCodes,
  weeklyDeliveries,
  onToggleHomeWinnerVisibility,
  onSaveWeeklyRewardConfig,
  onAddWeeklyPrizeCodes,
  onDeleteWeeklyPrizeCode,
  onSendWeeklyPrizeNow,
}: AdminDashboardViewProps) {
  const effectivePortalConfig = portalConfig ?? DEFAULT_HOTSPOT_CONFIG;
  const unreadCount = getTotalUnreadSupportCount(threads);
  const kpis = useMemo(
    () =>
      computeAdminDashboardKpis({
        customers,
        prizes,
        winners,
        threads,
      }),
    [customers, prizes, winners, threads]
  );

  const activeWeekTopCount = useMemo(
    () =>
      computeWeeklyTopConsumers({
        window: getAdenWeekWindowForMillis(Date.now()),
        customers,
        customerVoucherUsages: customerVoucherUsages ?? [],
      }).top10.length,
    [customers, customerVoucherUsages]
  );

  const unreadNotificationsCount = useMemo(
    () => countUnreadNotificationLog(notificationLog),
    [notificationLog]
  );

  const [pendingOtaUpdatesCount, setPendingOtaUpdatesCount] = useState(0);
  const [activeOtaDeploymentVersion, setActiveOtaDeploymentVersion] = useState(0);
  const [otaSubscriptionTick, setOtaSubscriptionTick] = useState(0);
  const [wifiDevicesSummary, setWifiDevicesSummary] = useState<{
    totalDevices: number;
    mappedDevices: number;
  }>({ totalDevices: 0, mappedDevices: 0 });
  const [focusedCustomerRequest, setFocusedCustomerRequest] = useState<{
    uid: string;
    token: number;
  } | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleOtaDemoChange = () => {
      setOtaSubscriptionTick((prev) => prev + 1);
    };
    window.addEventListener('nitro-ota-demo-changed', handleOtaDemoChange);
    return () => {
      window.removeEventListener('nitro-ota-demo-changed', handleOtaDemoChange);
    };
  }, []);

  useEffect(() => {
    if (!isCloudAdmin) {
      setPendingOtaUpdatesCount(0);
      setActiveOtaDeploymentVersion(0);
      return;
    }

    const unsubUpdates = subscribeAppUpdates(
      (items) => {
        setPendingOtaUpdatesCount(
          items.filter((item) => item.status === 'pending').length
        );
      },
      () => {
        // Silently ignore transient listener errors on hub badge summary
      }
    );

    const unsubActive = subscribeActiveUpdate(
      (active) => {
        setActiveOtaDeploymentVersion(active?.deploymentVersion ?? 0);
      },
      () => {
        // Silently ignore transient listener errors on hub badge summary
      }
    );

    return () => {
      unsubUpdates();
      unsubActive();
    };
  }, [isCloudAdmin, otaSubscriptionTick]);

  const hubMetrics = useMemo(
    () =>
      computeAdminControlHubMetrics({
        unreadNotificationsCount,
        totalNotificationsCount: notificationLog.length,
        customers,
        wifiDevicesCount: wifiDevicesSummary.totalDevices,
        mappedWifiDevicesCount: wifiDevicesSummary.mappedDevices,
        topConsumersCount: activeWeekTopCount,
        weeklyArchivesCount: weeklyArchives.filter((a) => a.status === 'FINALIZED').length,
        winners,
        wheelGovernance,
        prizes,
        threads,
        adsCount: ads.length,
        dropdownItemsCount: countTotalDropdownItems(effectivePortalConfig),
        pendingSyncCount,
        pendingOtaUpdatesCount,
        activeOtaDeploymentVersion,
      }),
    [
      unreadNotificationsCount,
      notificationLog.length,
      customers,
      wifiDevicesSummary.totalDevices,
      wifiDevicesSummary.mappedDevices,
      activeWeekTopCount,
      weeklyArchives,
      winners,
      wheelGovernance,
      prizes,
      threads,
      ads.length,
      effectivePortalConfig,
      pendingSyncCount,
      pendingOtaUpdatesCount,
      activeOtaDeploymentVersion,
    ]
  );

  const priorityAlerts = useMemo(
    () =>
      computeAdminPriorityAlerts({
        metrics: hubMetrics,
        prizes,
      }),
    [hubMetrics, prizes]
  );

  if (!isCloudAdmin) {
    return (
      <div
        data-testid="admin-unauthorized-guard"
        className="rounded-[24px] hud-glass-panel p-6 text-center space-y-4"
      >
        <div className="w-12 h-12 mx-auto rounded-2xl bg-rose-500/14 dark:bg-rose-500/20 border border-rose-500/35 dark:border-rose-400/40 flex items-center justify-center text-rose-700 dark:text-rose-300">
          <ShieldCheck className="w-6 h-6" />
        </div>
        <div className="space-y-1">
          <h2 className="text-base font-black text-slate-900 dark:text-white">
            صلاحية غير متوفرة
          </h2>
          <p className="text-xs text-slate-600 dark:text-[#9CA8C7] leading-relaxed">
            لوحة الإدارة وبيانات المشتركين ومخزون الجوائز مخصصة حصرياً لحساب الإدارة العليا الموثق (MT).
          </p>
        </div>
        <button
          type="button"
          onClick={onBack}
          className="min-h-[44px] inline-flex items-center gap-1.5 px-5 py-2 rounded-xl hud-action-tile text-xs font-bold text-violet-700 dark:text-[#C4B5FD] cursor-pointer"
        >
          <ArrowRight className="w-4 h-4" />
          <span>العودة للرئيسية</span>
        </button>
      </div>
    );
  }

  const isSectionView = hubViewMode === 'section';

  return (
    <div className="space-y-4" data-testid="admin-dashboard-view">
      {/* MT Super Admin Header */}
      <div className="relative rounded-[22px] hud-glass-panel p-4 flex items-center justify-between gap-2 overflow-hidden">
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-8 top-0 h-px hud-top-hairline"
        />
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-sky-500 to-violet-600 dark:from-[#00E5FF]/25 dark:to-[#8B5CF6]/35 border border-sky-400/60 dark:border-[#00E5FF]/50 flex items-center justify-center text-white font-black text-sm shrink-0 shadow-[0_6px_16px_-4px_rgba(37,99,235,0.45)] dark:shadow-[0_0_18px_-4px_rgba(0,229,255,0.5)]">
            <LayoutDashboard className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-black text-slate-900 dark:text-white truncate">
              لوحة التحكم الرئيسية · MT
            </h2>
            <p className="text-[11px] text-slate-600 dark:text-[#9CA8C7] truncate">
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
          className="min-h-[42px] inline-flex items-center gap-1.5 px-3 py-2 rounded-xl hud-action-tile text-xs font-bold text-violet-700 dark:text-[#C4B5FD] cursor-pointer whitespace-nowrap shrink-0"
        >
          <ArrowRight className="w-4 h-4 ltr:rotate-180" />
          <span>{isSectionView ? 'لوحة التحكم' : 'رجوع'}</span>
        </button>
      </div>

      {/* Top KPI Summary Strip */}
      <div
        data-testid="admin-kpi-strip"
        className="grid grid-cols-2 sm:grid-cols-4 gap-2"
      >
        <div className="rounded-2xl hud-subpanel p-3">
          <div className="text-[10px] text-slate-600 dark:text-[#9CA8C7]">إجمالي العملاء</div>
          <div className="text-base font-black font-mono text-slate-900 dark:text-white tabular-nums">
            {kpis.totalCustomers}
          </div>
        </div>
        <div className="rounded-2xl hud-subpanel p-3">
          <div className="text-[10px] text-slate-600 dark:text-[#9CA8C7]">مُزامَن / معلق</div>
          <div className="text-base font-black font-mono tabular-nums">
            <span className="text-emerald-700 dark:text-emerald-300">{kpis.syncedCustomers}</span>
            <span className="text-slate-400 dark:text-[#64748B]"> / </span>
            <span className="text-amber-700 dark:text-amber-300">{kpis.pendingSyncCustomers}</span>
          </div>
        </div>
        <div className="rounded-2xl hud-subpanel p-3">
          <div className="text-[10px] text-slate-600 dark:text-[#9CA8C7]">كروت الجوائز المتاحة</div>
          <div className="text-base font-black font-mono text-sky-700 dark:text-[#00E5FF] tabular-nums">
            {kpis.availablePrizes}
          </div>
        </div>
        <div className="rounded-2xl hud-subpanel p-3">
          <div className="text-[10px] text-slate-600 dark:text-[#9CA8C7]">المصروفة / الفائزون</div>
          <div className="text-base font-black font-mono tabular-nums">
            <span className="text-violet-700 dark:text-[#E9D5FF]">{kpis.distributedPrizes}</span>
            <span className="text-slate-400 dark:text-[#64748B]"> · </span>
            <span className="text-emerald-700 dark:text-emerald-300">{kpis.wheelWinnersCount}</span>
          </div>
        </div>
      </div>

      {!isSectionView ? (
        <div className="space-y-4">
          <AdminControlHub
            metrics={hubMetrics}
            pinnedSections={pinnedSections}
            unseenCounts={unseenCounts}
            priorityAlerts={priorityAlerts}
            onSelectSection={(sec) => onSelectSection?.(sec)}
            onTogglePinSection={onTogglePinSection}
          />
          <FootballAdminMiniPanel isAdmin />
        </div>
      ) : (
        <motion.div
          key={activeSection}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          className="space-y-4"
        >
          {/* Active Section Banner */}
          {(() => {
            const meta = ADMIN_SECTION_META[activeSection];
            const ActiveIcon = meta.Icon;
            const isSectionPinned = pinnedSections.includes(activeSection);
            return (
              <div
                data-testid="admin-active-section-banner"
                className="rounded-2xl hud-subpanel border-violet-500/30 dark:border-[#C084FC]/35 px-3.5 py-2.5 flex items-center justify-between gap-2"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-8 h-8 rounded-xl bg-violet-500/14 dark:bg-[#8B5CF6]/20 border border-violet-500/35 dark:border-[#C084FC]/45 flex items-center justify-center text-sky-700 dark:text-[#00E5FF] shrink-0">
                    <ActiveIcon className="w-4 h-4" />
                  </span>
                  <span className="text-xs sm:text-sm font-black text-slate-900 dark:text-white truncate">
                    {meta.label}
                  </span>
                  {activeSection === 'inbox' && unreadCount > 0 && (
                    <span className="min-w-[20px] h-[20px] px-1.5 rounded-full bg-[#A855F7] text-white text-[10px] font-black flex items-center justify-center tabular-nums shrink-0">
                      {unreadCount}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {onTogglePinSection && (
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
                          ? 'bg-amber-500/18 dark:bg-amber-400/20 border-amber-500/40 dark:border-amber-400/45 text-amber-600 dark:text-amber-300'
                          : 'bg-slate-100/80 hover:bg-amber-500/10 dark:bg-white/[0.06] dark:hover:bg-white/[0.1] border-indigo-500/15 dark:border-white/[0.1] text-slate-500 dark:text-[#94A3B8]'
                      }`}
                    >
                      <Star
                        className="w-3.5 h-3.5"
                        strokeWidth={2.2}
                        fill={isSectionPinned ? 'currentColor' : 'none'}
                      />
                    </button>
                  )}
                  {onReturnToHub && (
                    <button
                      type="button"
                      data-testid="admin-section-back-to-hub-btn"
                      onClick={onReturnToHub}
                      className="min-h-[34px] px-2.5 py-1 rounded-xl bg-slate-100/80 hover:bg-slate-200/80 dark:bg-white/[0.06] dark:hover:bg-white/[0.1] border border-indigo-500/15 dark:border-white/[0.1] inline-flex items-center gap-1.5 text-[11px] font-extrabold text-sky-700 dark:text-[#00E5FF] cursor-pointer whitespace-nowrap shrink-0 transition-colors"
                    >
                      <LayoutDashboard className="w-3.5 h-3.5 shrink-0" />
                      <span>كل الأقسام</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })()}

          {/* Active Section */}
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
              customerVoucherUsages={customerVoucherUsages}
              onMessageCustomer={onMessageCustomer}
              pendingSyncCount={pendingSyncCount}
              onUpdateCustomer={onUpdateCustomer}
              onDisableCustomer={onDisableCustomer}
              onPermanentDeleteCustomer={onPermanentDeleteCustomer}
              onMarkPendingSynced={onMarkPendingSynced}
              onSyncAllCustomersNow={onSyncAllCustomersNow}
              isSyncingCustomers={isSyncingCustomers}
              onExportSyncBundle={onExportSyncBundle}
              onImportSyncBundle={onImportSyncBundle}
              focusedCustomerRequest={focusedCustomerRequest}
              onClearFocusedCustomer={() => setFocusedCustomerRequest(null)}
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
              customerVoucherUsages={customerVoucherUsages ?? []}
              weeklyArchives={weeklyArchives}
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
              weeklyShowcase={weeklyShowcase}
              weeklyRewardConfig={weeklyRewardConfig}
              weeklyPrizeCodes={weeklyPrizeCodes}
              weeklyDeliveries={weeklyDeliveries}
              onToggleHomeWinnerVisibility={onToggleHomeWinnerVisibility}
              onSaveWeeklyRewardConfig={onSaveWeeklyRewardConfig}
              onAddWeeklyPrizeCodes={onAddWeeklyPrizeCodes}
              onDeleteWeeklyPrizeCode={onDeleteWeeklyPrizeCode}
              onSendWeeklyPrizeNow={onSendWeeklyPrizeNow}
            />
          )}

          {activeSection === 'wheel-winners' && (
            <AdminWheelWinnersSection
              winners={winners}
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
              prizes={prizes}
              onSaveGovernance={onSaveWheelGovernance}
            />
          )}

          {activeSection === 'prize-inventory' && (
            <AdminPrizeInventorySection
              prizes={prizes}
              onBulkAddPrizes={onBulkAddPrizes}
              onUpdatePrizeStatus={onUpdatePrizeStatus}
              onDeletePrizes={onDeletePrizes}
            />
          )}

          {activeSection === 'inbox' && (
            <AdminInboxSection
              threads={threads}
              selectedChatTarget={selectedChatTarget}
              onClearChatTarget={onClearChatTarget}
              onSelectThread={onSelectThread}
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
              defaultAppsMeta={defaultAppsMeta}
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

          {activeSection === 'ota-updates' && <AdminUpdatesPanel />}
        </motion.div>
      )}
    </div>
  );
}
