import { useCallback, useEffect, useRef, useState } from 'react';
import type { User as FirebaseUser } from 'firebase/auth';
import type {
  AdminCustomerRecord,
  AdminSupportThread,
  AuthSessionState,
  ClientSyncReport,
  CustomerVoucherUsageRecord,
  DailyUsagePoint,
  DbOperationLogEntry,
  DbSizeHistoryPoint,
  GameWinnerRecord,
  LocalDbSizeSummary,
  PrizeVoucherRecord,
  PublicWinnerEntry,
  RelayMonitorSummary,
  UsedVoucherRecord,
  UsedVoucherSessionRecord,
  WeeklyTopConsumerArchiveRecord,
} from '../types/nitroFeatures';
import {
  backupAndMigrateLegacyStorage,
  getActiveResetEpoch,
  loadDbOperationLogs,
  loadDbSizeHistory,
  loadLocalCustomerVoucherUsages,
  loadLocalCustomers,
  loadLocalDailyUsage,
  loadLocalPrizeInventory,
  loadLocalSupportThreads,
  loadLocalUsedVouchers,
  loadLocalVoucherSessions,
  loadLocalWeeklyTopConsumerArchives,
  loadLocalWinners,
  loadPendingSyncQueue,
  measureLocalDbSizeSummary,
  subscribeLocalSyncChannel,
} from '../services/localNitroDb';
import {
  fetchRelayMonitorSummary,
  runHybridManualSync,
  subscribeCloudRegisteredCustomersForAdmin,
  subscribeHybridRelayListener,
  subscribeRealtimeSupportChats,
  syncRemoteResetEpoch,
} from '../services/relaySyncService';
import { subscribePublicRecentWinners } from '../services/nitroFirebaseService';
import { reconcileWelcomePrizePoolWithAdminLocalInventory } from '../services/welcomePrizeAndDeviceService';
import {
  resolveHydrationRole,
  shouldHydrateStoreGroup,
} from './roleScopedHydration';

export interface UseRoleScopedDataDomainParams {
  authState: AuthSessionState;
  firebaseUser: FirebaseUser | null;
  isVerifiedSession: boolean;
  isCloudAdmin: boolean;
  adminCheckResolvedUid: string | null;
  needsGoogleProfileCompletion?: boolean;
  hasActiveUserProfile?: boolean;
  activeVoucherCode: string;
  onBriefNotice: (msg: string) => void;
}

export function useRoleScopedDataDomain({
  authState,
  firebaseUser,
  isVerifiedSession,
  isCloudAdmin,
  adminCheckResolvedUid,
  needsGoogleProfileCompletion = false,
  hasActiveUserProfile = true,
  activeVoucherCode,
  onBriefNotice,
}: UseRoleScopedDataDomainParams) {
  const [dailyUsageRecords, setDailyUsageRecords] = useState<DailyUsagePoint[]>(
    []
  );
  const [usedVouchers, setUsedVouchers] = useState<UsedVoucherRecord[]>([]);
  const [customerVoucherUsages, setCustomerVoucherUsages] = useState<
    CustomerVoucherUsageRecord[]
  >([]);
  const [voucherSessions, setVoucherSessions] = useState<
    UsedVoucherSessionRecord[]
  >([]);
  const [gameWinners, setGameWinners] = useState<GameWinnerRecord[]>([]);
  const [cloudPublicWinners, setCloudPublicWinners] = useState<
    PublicWinnerEntry[]
  >([]);
  const [prizeInventory, setPrizeInventory] = useState<PrizeVoucherRecord[]>([]);
  const [adminCustomers, setAdminCustomers] = useState<AdminCustomerRecord[]>(
    []
  );
  const [adminThreads, setAdminThreads] = useState<AdminSupportThread[]>([]);
  const [weeklyTopConsumerArchives, setWeeklyTopConsumerArchives] = useState<
    WeeklyTopConsumerArchiveRecord[]
  >([]);
  const [topConsumersLastUpdatedAtMillis, setTopConsumersLastUpdatedAtMillis] =
    useState<number>(Date.now());
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [localStoreHydrated, setLocalStoreHydrated] = useState(false);

  const [clientSyncReport, setClientSyncReport] =
    useState<ClientSyncReport | null>(null);
  const [isSyncBusy, setIsSyncBusy] = useState(false);
  const [dbSizeSummary, setDbSizeSummary] = useState<LocalDbSizeSummary | null>(
    null
  );
  const [dbSizeHistory, setDbSizeHistory] = useState<DbSizeHistoryPoint[]>([]);
  const [dbOpsLogs, setDbOpsLogs] = useState<DbOperationLogEntry[]>([]);
  const [relaySummary, setRelaySummary] = useState<RelayMonitorSummary | null>(
    null
  );
  const [activeResetEpoch, setActiveResetEpoch] = useState(0);
  const [isDbControlBusy, setIsDbControlBusy] = useState(false);

  const onBriefNoticeRef = useRef(onBriefNotice);
  onBriefNoticeRef.current = onBriefNotice;

  const hydrationRole = resolveHydrationRole({
    isVerifiedSession,
    isCloudAdmin,
  });

  const hydrateFromLocalStore = useCallback(async () => {
    try {
      await backupAndMigrateLegacyStorage();
      if (hydrationRole === 'guest') {
        setDailyUsageRecords([]);
        setUsedVouchers([]);
        setCustomerVoucherUsages([]);
        setVoucherSessions([]);
        setAdminCustomers([]);
        setPrizeInventory([]);
        setAdminThreads([]);
        setPendingSyncCount(0);
        setClientSyncReport(null);
        setRelaySummary(null);
        setDbSizeSummary(null);
        setDbSizeHistory([]);
        setDbOpsLogs([]);
        setWeeklyTopConsumerArchives([]);
        return;
      }

      const [usage, vouchers, sessions, winners, threads, queue] =
        await Promise.all([
          loadLocalDailyUsage(),
          loadLocalUsedVouchers(),
          loadLocalVoucherSessions(),
          loadLocalWinners(),
          loadLocalSupportThreads(),
          loadPendingSyncQueue(),
        ]);

      setDailyUsageRecords(usage);
      setUsedVouchers(vouchers);
      setVoucherSessions(sessions);
      setGameWinners(winners);
      setAdminThreads(threads);
      setPendingSyncCount(queue.length);

      if (shouldHydrateStoreGroup(hydrationRole, 'admin_customers')) {
        const [
          custVouchers,
          customers,
          prizes,
          sizeSum,
          sizeHist,
          opsLogs,
          epochVal,
          weeklyArchives,
        ] = await Promise.all([
          loadLocalCustomerVoucherUsages(),
          loadLocalCustomers(),
          loadLocalPrizeInventory(),
          measureLocalDbSizeSummary(),
          loadDbSizeHistory(),
          loadDbOperationLogs(),
          getActiveResetEpoch(),
          loadLocalWeeklyTopConsumerArchives(),
        ]);
        setCustomerVoucherUsages(custVouchers);
        setAdminCustomers(customers);
        setPrizeInventory(prizes);
        setDbSizeSummary(sizeSum);
        setDbSizeHistory(sizeHist);
        setDbOpsLogs(opsLogs);
        setActiveResetEpoch(epochVal);
        setWeeklyTopConsumerArchives(weeklyArchives);
        setTopConsumersLastUpdatedAtMillis(Date.now());
      } else {
        setCustomerVoucherUsages([]);
        setAdminCustomers([]);
        setPrizeInventory([]);
        setDbSizeSummary(null);
        setDbSizeHistory([]);
        setDbOpsLogs([]);
        setWeeklyTopConsumerArchives([]);
      }
    } catch {
      // Non-fatal fallback if IndexedDB restricted in private browsing
    } finally {
      setLocalStoreHydrated(true);
    }
  }, [hydrationRole]);

  useEffect(() => {
    void hydrateFromLocalStore();
    return subscribeLocalSyncChannel(() => {
      void hydrateFromLocalStore();
    });
  }, [hydrateFromLocalStore]);

  // Public Recent Winners (Non-PII display stream)
  useEffect(() => {
    const unsubPublicWinners = subscribePublicRecentWinners(
      (entries) => {
        setCloudPublicWinners(entries);
      },
      () => {
        // Silent fallback to local winners
      }
    );
    return () => unsubPublicWinners();
  }, []);

  const handleRefreshDbMetrics = useCallback(async () => {
    if (!isCloudAdmin) return;
    setIsDbControlBusy(true);
    try {
      const [sizeSum, sizeHist, opsLogs, relaySum, epoch] = await Promise.all([
        measureLocalDbSizeSummary(),
        loadDbSizeHistory(),
        loadDbOperationLogs(),
        fetchRelayMonitorSummary(),
        syncRemoteResetEpoch(),
      ]);
      setDbSizeSummary(sizeSum);
      setDbSizeHistory(sizeHist);
      setDbOpsLogs(opsLogs);
      setRelaySummary(relaySum);
      setActiveResetEpoch(epoch);
    } finally {
      setIsDbControlBusy(false);
    }
  }, [isCloudAdmin]);

  const syncInFlightRef = useRef<boolean>(false);
  const rerunSyncRequestedRef = useRef<boolean>(false);
  const canUseRelaySync =
    authState === 'verified' &&
    Boolean(firebaseUser) &&
    adminCheckResolvedUid === firebaseUser?.uid &&
    (isCloudAdmin || (!needsGoogleProfileCompletion && hasActiveUserProfile));

  const triggerLiveHybridSync = useCallback(
    async (silent = false) => {
      if (authState !== 'verified' || !firebaseUser) {
        if (!silent) {
          onBriefNoticeRef.current(
            'سجّل دخول حسابك الموثق أولاً للمزامنة عبر الإنترنت، أو استخدم الحزمة المحلية.'
          );
        }
        return;
      }
      if (!isCloudAdmin && (needsGoogleProfileCompletion || !hasActiveUserProfile)) {
        return;
      }
      if (syncInFlightRef.current) {
        rerunSyncRequestedRef.current = true;
        return;
      }
      syncInFlightRef.current = true;
      setIsSyncBusy(true);
      try {
        let report: ClientSyncReport | null = null;
        do {
          rerunSyncRequestedRef.current = false;
          report = await runHybridManualSync({
            uid: firebaseUser.uid,
            isAdmin: isCloudAdmin,
            activeVoucherCode: activeVoucherCode || undefined,
            forceCloudCustomersSync: !silent,
            skipMonitorMetrics: silent,
            onStatusChange: (status) => {
              setClientSyncReport((prev) => ({
                lastSyncedAtMillis: prev?.lastSyncedAtMillis ?? null,
                sentCount: prev?.sentCount ?? 0,
                receivedCount: prev?.receivedCount ?? 0,
                failedCount: prev?.failedCount ?? 0,
                pendingCount: prev?.pendingCount ?? 0,
                connectionState:
                  typeof navigator !== 'undefined' && !navigator.onLine
                    ? 'offline'
                    : 'online',
                latestStatus: status,
                lastError: null,
              }));
            },
            onHydrate: hydrateFromLocalStore,
          });
          setClientSyncReport(report);
        } while (rerunSyncRequestedRef.current);

        if (isCloudAdmin) {
          await reconcileWelcomePrizePoolWithAdminLocalInventory().catch(
            () => undefined
          );
        }
        await hydrateFromLocalStore();
        if (isCloudAdmin && !silent) {
          await handleRefreshDbMetrics();
        }
        if (!silent && report) {
          onBriefNoticeRef.current(
            report.failedCount > 0
              ? `اكتملت المزامنة مع ${report.failedCount} عناصر معلقة`
              : `تمت المزامنة: أُرسل ${report.sentCount} واستُقبل ${report.receivedCount}`
          );
        }
      } catch (err) {
        const msg =
          err instanceof Error && !err.message.includes('PERMISSION_DENIED')
            ? err.message
            : 'تعذر الاتصال بخدمة المزامنة حالياً.';
        setClientSyncReport((prev) => ({
          lastSyncedAtMillis: prev?.lastSyncedAtMillis ?? null,
          sentCount: prev?.sentCount ?? 0,
          receivedCount: prev?.receivedCount ?? 0,
          failedCount: prev?.failedCount ?? 1,
          pendingCount: prev?.pendingCount ?? 0,
          connectionState:
            typeof navigator !== 'undefined' && !navigator.onLine
              ? 'offline'
              : 'online',
          latestStatus: 'FAILED',
          lastError: msg,
        }));
        if (!silent) {
          onBriefNoticeRef.current(msg);
        }
      } finally {
        syncInFlightRef.current = false;
        setIsSyncBusy(false);
      }
    },
    [
      authState,
      firebaseUser,
      isCloudAdmin,
      needsGoogleProfileCompletion,
      hasActiveUserProfile,
      activeVoucherCode,
      hydrateFromLocalStore,
      handleRefreshDbMetrics,
    ]
  );

  const activeVoucherCodeRef = useRef(activeVoucherCode);
  activeVoucherCodeRef.current = activeVoucherCode;
  const hydrateFromLocalStoreRef = useRef(hydrateFromLocalStore);
  hydrateFromLocalStoreRef.current = hydrateFromLocalStore;
  const triggerLiveHybridSyncRef = useRef(triggerLiveHybridSync);
  triggerLiveHybridSyncRef.current = triggerLiveHybridSync;
  const firebaseUserUid = firebaseUser?.uid ?? '';

  // Hybrid Firestore Relay Live Listener + Auto-Sync on Verified Login, Online & Visibility Restore
  useEffect(() => {
    if (!canUseRelaySync || !firebaseUserUid) {
      return;
    }

    const onHydrateStable = () => hydrateFromLocalStoreRef.current();
    void triggerLiveHybridSyncRef.current(true);

    const unsubRelay = subscribeHybridRelayListener({
      uid: firebaseUserUid,
      isAdmin: isCloudAdmin,
      activeVoucherCode: activeVoucherCodeRef.current || undefined,
      onStatusChange: (status) => {
        setClientSyncReport((prev) =>
          prev
            ? { ...prev, latestStatus: status }
            : {
                lastSyncedAtMillis: null,
                sentCount: 0,
                receivedCount: 0,
                failedCount: 0,
                pendingCount: 0,
                connectionState: 'online',
                latestStatus: status,
                lastError: null,
              }
        );
      },
      onHydrate: onHydrateStable,
    });

    const unsubRealtimeChats = subscribeRealtimeSupportChats({
      uid: firebaseUserUid,
      isAdmin: isCloudAdmin,
      onHydrate: onHydrateStable,
    });

    const unsubCloudCustomers = subscribeCloudRegisteredCustomersForAdmin({
      isAdmin: isCloudAdmin,
      onHydrate: onHydrateStable,
    });

    const onOnline = () => {
      void triggerLiveHybridSyncRef.current(true);
    };
    const onNativeNetworkChange = (event: Event) => {
      const online = (event as CustomEvent<{ online?: boolean }>)?.detail?.online;
      if (online !== false) {
        void triggerLiveHybridSyncRef.current(true);
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void triggerLiveHybridSyncRef.current(true);
      }
    };
    const onAppResume = () => {
      void triggerLiveHybridSyncRef.current(true);
    };
    const onSupportPending = () => {
      if (typeof navigator === 'undefined' || navigator.onLine !== false) {
        void triggerLiveHybridSyncRef.current(true);
      }
    };
    const periodicAutoSyncTimer = window.setInterval(() => {
      if (
        document.visibilityState === 'visible' &&
        (typeof navigator === 'undefined' || navigator.onLine !== false)
      ) {
        void triggerLiveHybridSyncRef.current(true);
      }
    }, 60_000);

    window.addEventListener('online', onOnline);
    window.addEventListener('nitro:network-change', onNativeNetworkChange);
    window.addEventListener('nitro:app-resume', onAppResume);
    window.addEventListener('nitro:support-pending', onSupportPending);
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      window.clearInterval(periodicAutoSyncTimer);
      unsubRelay();
      unsubRealtimeChats();
      unsubCloudCustomers();
      window.removeEventListener('online', onOnline);
      window.removeEventListener('nitro:network-change', onNativeNetworkChange);
      window.removeEventListener('nitro:app-resume', onAppResume);
      window.removeEventListener('nitro:support-pending', onSupportPending);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [canUseRelaySync, firebaseUserUid, isCloudAdmin]);

  // Automatically flush queued changes & sync newly activated voucher codes without manual trigger
  useEffect(() => {
    if (!canUseRelaySync || !firebaseUserUid) return;
    if (pendingSyncCount <= 0 && !activeVoucherCode) return;
    const timer = window.setTimeout(() => {
      if (typeof navigator === 'undefined' || navigator.onLine !== false) {
        void triggerLiveHybridSyncRef.current(true);
      }
    }, 400);
    return () => window.clearTimeout(timer);
  }, [canUseRelaySync, firebaseUserUid, pendingSyncCount, activeVoucherCode]);

  return {
    hydrationRole,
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
    clientSyncReport,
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
  };
}
