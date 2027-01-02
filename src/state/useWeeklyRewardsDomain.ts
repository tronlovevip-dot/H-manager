import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import type { User as FirebaseUser } from 'firebase/auth';
import type {
  AdCampaign,
  AdminCustomerRecord,
  AdminSupportThread,
  AdminTabSection,
  CustomerVoucherUsageRecord,
  DbOperationLogEntry,
  GameWinnerRecord,
  PortalSubRoute,
  PrizeVoucherRecord,
  UserProfile,
  WeeklyCompetitionResetState,
  WeeklyPrizeCodeRecord,
  WeeklyTopConsumerArchiveRecord,
  WeeklyWinnerDeliveryRecord,
  WeeklyWinnerRewardConfig,
  WeeklyWinnerShowcaseConfig,
} from '../types/nitroFeatures';
import {
  buildRolloverWeeklyCompetitionReset,
  getAdenWeekWindowForMillis,
} from '../utils/topConsumersLogic';
import {
  loadLocalSupportThreads,
  saveLocalSupportMessage,
} from '../services/localNitroDb';
import { scrollToTopInstant } from '../utils/sectionPreloadLogic';
import {
  loadLocalNotificationLog,
  loadLocalPinnedSections,
  loadLocalSectionUnseenCounts,
  persistLocalNotificationLog,
  persistLocalSectionUnseenCounts,
  saveAdminPinnedSections,
  subscribeAdminPinnedSections,
} from '../services/adminPreferencesService';
import {
  autoFinalizeEndedWeeksIfNeeded,
  fetchRemoteWeeklyTopConsumerArchivesOnce,
  persistWeeklyArchiveToCloud,
  subscribeWeeklyTopConsumerArchives,
} from '../services/weeklyTopConsumersService';
import {
  loadLocalWeeklyCompetitionReset,
  loadLocalWeeklyWinnerRewardConfig,
  loadLocalWeeklyWinnerShowcase,
  saveWeeklyCompetitionReset,
  saveWeeklyWinnerShowcase,
  subscribeAdminWeeklyWinnerDeliveries,
  subscribeUserWeeklyWinnerDeliveries,
  subscribeWeeklyCompetitionReset,
  subscribeWeeklyPrizeCodes,
  subscribeWeeklyWinnerRewardConfig,
  subscribeWeeklyWinnerShowcase,
  executeWeeklyWinnerPrizeDeliveries,
} from '../services/weeklyWinnerRewardsService';
import {
  applyAuditedCustomerRenameToWeeklyArchive,
  applyCanonicalCustomerNamesToWeeklyArchives,
  buildCustomerNameMap,
  doesWeeklyShowcaseNeedNameSync,
} from '../utils/customerNameSyncLogic';
import {
  DEFAULT_WEEKLY_CONGRATS_TEMPLATE,
  formatWeeklyWinnerCongratsMessage,
} from '../utils/weeklyWinnerRewardsLogic';
import {
  ADMIN_SECTION_META_MAP,
  MAX_PINNED_ADMIN_SECTIONS,
  togglePinnedSection,
} from '../utils/adminControlHubLogic';
import { getTotalUnreadSupportCount } from '../utils/adminManagementLogic';
import { AndroidBridge } from '../utils/androidBridge';
import {
  appendNotificationLogEntries,
  clearSectionUnseenCount,
  createEmptyUnseenCounts,
  diffAdminSectionActivity,
  markAllNotificationsRead,
  markNotificationEntryRead,
  markSectionNotificationsRead,
  resetAllAdminUnseenCounts,
  type AdminNotificationLogEntry,
  type AdminSectionActivityBaseline,
  type AdminSectionNotificationItem,
  type AdminSectionUnseenCounts,
} from '../utils/adminSectionAlertsLogic';

export interface UseWeeklyRewardsDomainParams {
  firebaseUser: FirebaseUser | null;
  userProfile: UserProfile | null;
  isVerifiedSession: boolean;
  isCloudAdmin: boolean;
  localStoreHydrated: boolean;
  activeRoute: PortalSubRoute;
  setActiveRoute: Dispatch<SetStateAction<PortalSubRoute>>;
  adminCustomers: AdminCustomerRecord[];
  customerVoucherUsages: CustomerVoucherUsageRecord[];
  gameWinners: GameWinnerRecord[];
  prizeInventory: PrizeVoucherRecord[];
  adminThreads: AdminSupportThread[];
  setAdminThreads: Dispatch<SetStateAction<AdminSupportThread[]>>;
  adminAds: AdCampaign[];
  wheelUpdatedAtMillis: number;
  dropdownUpdatedAtMillis: number;
  dbOpsLogs: DbOperationLogEntry[];
  pendingSyncCount: number;
  weeklyTopConsumerArchives: WeeklyTopConsumerArchiveRecord[];
  setWeeklyTopConsumerArchives: Dispatch<
    SetStateAction<WeeklyTopConsumerArchiveRecord[]>
  >;
  setTopConsumersLastUpdatedAtMillis: Dispatch<SetStateAction<number>>;
  onRefreshDbMetrics: () => Promise<void>;
  onBriefNotice: (msg: string) => void;
}

export function useWeeklyRewardsDomain({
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
  wheelUpdatedAtMillis,
  dropdownUpdatedAtMillis,
  dbOpsLogs,
  pendingSyncCount,
  weeklyTopConsumerArchives,
  setWeeklyTopConsumerArchives,
  setTopConsumersLastUpdatedAtMillis,
  onRefreshDbMetrics,
  onBriefNotice,
}: UseWeeklyRewardsDomainParams) {
  const [adminSection, setAdminSection] = useState<AdminTabSection>('customers');
  const [adminHubViewMode, setAdminHubViewMode] = useState<'hub' | 'section'>(
    'hub'
  );
  const [pinnedAdminSections, setPinnedAdminSections] = useState<
    AdminTabSection[]
  >([]);
  const [sectionUnseenCounts, setSectionUnseenCounts] =
    useState<AdminSectionUnseenCounts>(() => createEmptyUnseenCounts());
  const [notificationLog, setNotificationLog] = useState<
    AdminNotificationLogEntry[]
  >([]);
  const [activeScreenNotification, setActiveScreenNotification] =
    useState<AdminSectionNotificationItem | null>(null);

  const [weeklyWinnerShowcase, setWeeklyWinnerShowcase] =
    useState<WeeklyWinnerShowcaseConfig>(() => loadLocalWeeklyWinnerShowcase());
  const [remoteWeeklyShowcase, setRemoteWeeklyShowcase] = useState<
    WeeklyWinnerShowcaseConfig | null | undefined
  >(undefined);
  const [weeklyRewardConfig, setWeeklyRewardConfig] =
    useState<WeeklyWinnerRewardConfig>(() =>
      loadLocalWeeklyWinnerRewardConfig()
    );
  const [weeklyCompetitionReset, setWeeklyCompetitionReset] =
    useState<WeeklyCompetitionResetState>(() => loadLocalWeeklyCompetitionReset());
  const [weeklyPrizeCodes, setWeeklyPrizeCodes] = useState<
    WeeklyPrizeCodeRecord[]
  >([]);
  const [adminWeeklyDeliveries, setAdminWeeklyDeliveries] = useState<
    WeeklyWinnerDeliveryRecord[]
  >([]);
  const [userWeeklyDeliveries, setUserWeeklyDeliveries] = useState<
    WeeklyWinnerDeliveryRecord[]
  >([]);

  const notificationQueueRef = useRef<AdminSectionNotificationItem[]>([]);
  const adminActivityBaselineRef = useRef<AdminSectionActivityBaseline | null>(
    null
  );
  const adminBootstrapUntilRef = useRef<number>(0);
  const adminUnseenCountsRef = useRef<AdminSectionUnseenCounts>(
    sectionUnseenCounts
  );
  adminUnseenCountsRef.current = sectionUnseenCounts;
  const weeklyAutoFinalizeSigRef = useRef<string>('');
  const weeklyShowcaseSyncSigRef = useRef<string>('');
  const weeklyAutoDispatchSigRef = useRef<string>('');
  const syncedUserDeliveryIdsRef = useRef<Set<string>>(new Set());
  const onBriefNoticeRef = useRef(onBriefNotice);
  onBriefNoticeRef.current = onBriefNotice;

  // Public Home Screen Weekly Winner Showcase Subscription
  useEffect(() => {
    return subscribeWeeklyWinnerShowcase(setWeeklyWinnerShowcase, {
      onRemoteSnapshot: (remote) => setRemoteWeeklyShowcase(remote),
    });
  }, []);

  const userProfileRef = useRef(userProfile);
  userProfileRef.current = userProfile;

  // Private Winner Prize Delivery Subscription (verified non-admin subscribers only)
  useEffect(() => {
    const uid =
      isVerifiedSession && !isCloudAdmin ? firebaseUser?.uid ?? null : null;
    if (!uid) {
      setUserWeeklyDeliveries([]);
      return;
    }
    return subscribeUserWeeklyWinnerDeliveries(uid, (deliveries) => {
      setUserWeeklyDeliveries(deliveries);
      const currentProfile = userProfileRef.current;
      for (const d of deliveries) {
        if (syncedUserDeliveryIdsRef.current.has(d.deliveryId)) continue;
        syncedUserDeliveryIdsRef.current.add(d.deliveryId);
        const msgText = formatWeeklyWinnerCongratsMessage({
          template: DEFAULT_WEEKLY_CONGRATS_TEMPLATE,
          winnerName: d.winnerName || currentProfile?.fullName || 'مشترك نيترو',
          prizeCode: d.prizeCode,
          giftLabel: d.giftLabel,
          startYmd: d.startYmd,
          endYmd: d.endYmd,
        });
        void saveLocalSupportMessage({
          threadUid: uid,
          userName: d.winnerName || currentProfile?.fullName || 'مشترك نيترو',
          userPhone: currentProfile?.phone || '',
          message: {
            id: `weekly-prize-${d.deliveryId}`,
            senderId: d.sentByUid || 'mt-admin',
            isAdmin: true,
            text: msgText,
            timestampMillis: d.sentAtMillis || Date.now(),
            deliveryStatus: 'DELIVERED',
            syncState: 'SYNCED',
          },
          incrementUnreadForAdmin: false,
        }).then(setAdminThreads);
      }
    });
  }, [isVerifiedSession, isCloudAdmin, firebaseUser?.uid, setAdminThreads]);

  // Weekly Top Consumers Archives & Weekly Prize Rewards Subscriptions (MT Admin only)
  useEffect(() => {
    if (!isCloudAdmin || !isVerifiedSession) {
      return;
    }
    const unsubArchives = subscribeWeeklyTopConsumerArchives(
      true,
      (mergedArchives) => {
        setWeeklyTopConsumerArchives(mergedArchives);
        setTopConsumersLastUpdatedAtMillis(Date.now());
      }
    );
    const unsubRewardCfg = subscribeWeeklyWinnerRewardConfig(
      true,
      setWeeklyRewardConfig
    );
    const unsubCompetitionReset = subscribeWeeklyCompetitionReset(
      true,
      setWeeklyCompetitionReset
    );
    const unsubPrizeCodes = subscribeWeeklyPrizeCodes(true, setWeeklyPrizeCodes);
    const unsubDeliveries = subscribeAdminWeeklyWinnerDeliveries(
      true,
      setAdminWeeklyDeliveries
    );
    return () => {
      unsubArchives();
      unsubRewardCfg();
      unsubCompetitionReset();
      unsubPrizeCodes();
      unsubDeliveries();
    };
  }, [
    isCloudAdmin,
    isVerifiedSession,
    setWeeklyTopConsumerArchives,
    setTopConsumersLastUpdatedAtMillis,
  ]);

  // Idempotent auto-finalization of ended weeks + public showcase sync
  useEffect(() => {
    if (
      !isCloudAdmin ||
      !isVerifiedSession ||
      !firebaseUser ||
      !localStoreHydrated
    ) {
      return;
    }
    const sig = `${adminCustomers.length}|${customerVoucherUsages.length}|${weeklyTopConsumerArchives.length}|${firebaseUser.uid}`;
    if (weeklyAutoFinalizeSigRef.current === sig) return;
    weeklyAutoFinalizeSigRef.current = sig;

    let cancelled = false;
    void autoFinalizeEndedWeeksIfNeeded({
      customers: adminCustomers,
      customerVoucherUsages,
      existingArchives: weeklyTopConsumerArchives,
      adminUid: firebaseUser.uid,
    }).then(async (res) => {
      if (cancelled) return;
      if (res.newlyFinalizedWeekIds.length > 0) {
        setWeeklyTopConsumerArchives(res.archives);
        setTopConsumersLastUpdatedAtMillis(Date.now());
      }
      const latestFinalized =
        [...res.archives]
          .filter((a) => a.status === 'FINALIZED' && a.winners.length > 0)
          .sort((a, b) => b.weekId.localeCompare(a.weekId))[0] ?? null;
      if (
        latestFinalized &&
        weeklyWinnerShowcase.weekId !== latestFinalized.weekId
      ) {
        const syncedShowcase = await saveWeeklyWinnerShowcase({
          latestFinalizedArchive: latestFinalized,
          isVisible: weeklyWinnerShowcase.isVisible,
          adminUid: firebaseUser.uid,
        });
        if (!cancelled) {
          setWeeklyWinnerShowcase(syncedShowcase);
        }
        // Automatically mark fresh non-cumulative weekly cycle for contestants when
        // an ended week's winner is announced (never touches personal customer data).
        const currentWindow = getAdenWeekWindowForMillis(Date.now());
        if (
          latestFinalized.weekId < currentWindow.weekId &&
          weeklyCompetitionReset.activeWeekId !== currentWindow.weekId
        ) {
          const rollover = buildRolloverWeeklyCompetitionReset({
            nextWeekWindow: currentWindow,
            announcedWeekId: latestFinalized.weekId,
            previousResetRoundNumber: weeklyCompetitionReset.resetRoundNumber,
            nowMillis: Date.now(),
            actorUid: firebaseUser.uid,
          });
          const savedReset = await saveWeeklyCompetitionReset({
            resetState: rollover,
            adminUid: firebaseUser.uid,
          });
          if (!cancelled) {
            setWeeklyCompetitionReset(savedReset);
          }
        }
      }
    });
    return () => {
      cancelled = true;
    };
  }, [
    isCloudAdmin,
    isVerifiedSession,
    firebaseUser,
    localStoreHydrated,
    adminCustomers,
    customerVoucherUsages,
    weeklyTopConsumerArchives,
    weeklyWinnerShowcase.weekId,
    weeklyWinnerShowcase.isVisible,
    weeklyCompetitionReset.activeWeekId,
    weeklyCompetitionReset.resetRoundNumber,
    setWeeklyTopConsumerArchives,
    setTopConsumersLastUpdatedAtMillis,
  ]);

  // Self-heal public weekly winner showcase & remote archives when canonical customer names drift
  useEffect(() => {
    if (
      !isCloudAdmin ||
      !isVerifiedSession ||
      !firebaseUser ||
      !localStoreHydrated ||
      adminCustomers.length === 0 ||
      weeklyTopConsumerArchives.length === 0
    ) {
      return;
    }
    const nameByUid = buildCustomerNameMap(adminCustomers, [
      { uid: userProfile?.uid, fullName: userProfile?.fullName },
    ]);
    const canonicalArchives = applyCanonicalCustomerNamesToWeeklyArchives(
      weeklyTopConsumerArchives,
      nameByUid
    );
    const latestFinalized =
      [...canonicalArchives]
        .filter((a) => a.status === 'FINALIZED' && a.winners.length > 0)
        .sort((a, b) => b.weekId.localeCompare(a.weekId))[0] ?? null;
    if (!latestFinalized) return;

    // Compare against the authoritative Firestore snapshot (not optimistic local state)
    const authoritativeShowcase =
      remoteWeeklyShowcase !== undefined ? remoteWeeklyShowcase : weeklyWinnerShowcase;
    if (!doesWeeklyShowcaseNeedNameSync(authoritativeShowcase, latestFinalized)) {
      return;
    }

    const syncSig = `${latestFinalized.weekId}|${latestFinalized.winners
      .map((w) => `${w.uid}:${w.customerName}:${w.totalBytes}`)
      .join(',')}|${authoritativeShowcase?.weekId ?? ''}|${(authoritativeShowcase?.winners ?? [])
      .map((w) => `${w.customerName}:${w.totalBytes}`)
      .join(',')}|${authoritativeShowcase?.isVisible ?? weeklyWinnerShowcase.isVisible}`;
    if (weeklyShowcaseSyncSigRef.current === syncSig) return;
    weeklyShowcaseSyncSigRef.current = syncSig;

    let cancelled = false;
    void (async () => {
      const actorUid = firebaseUser.uid;
      const nowMillis = Date.now();
      try {
        const remoteArchives = await fetchRemoteWeeklyTopConsumerArchivesOnce().catch(
          () => [] as WeeklyTopConsumerArchiveRecord[]
        );
        const targetRemote = remoteArchives.find(
          (a) => a.weekId === latestFinalized.weekId && a.status === 'FINALIZED'
        );
        if (targetRemote) {
          const audited = applyAuditedCustomerRenameToWeeklyArchive(
            targetRemote,
            nameByUid,
            actorUid,
            nowMillis
          );
          if (audited !== targetRemote) {
            await persistWeeklyArchiveToCloud(audited, actorUid).catch(() => undefined);
          }
        }
        const syncedShowcase = await saveWeeklyWinnerShowcase({
          latestFinalizedArchive: latestFinalized,
          isVisible: authoritativeShowcase?.isVisible ?? weeklyWinnerShowcase.isVisible,
          adminUid: actorUid,
        });
        if (!cancelled && syncedShowcase) {
          setRemoteWeeklyShowcase(syncedShowcase);
          setWeeklyWinnerShowcase(syncedShowcase);
        }
      } catch {
        // Clear signature on failure so the next render/snapshot retries cleanly
        if (weeklyShowcaseSyncSigRef.current === syncSig) {
          weeklyShowcaseSyncSigRef.current = '';
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    isCloudAdmin,
    isVerifiedSession,
    firebaseUser,
    localStoreHydrated,
    adminCustomers,
    userProfile?.uid,
    userProfile?.fullName,
    weeklyTopConsumerArchives,
    weeklyWinnerShowcase,
    remoteWeeklyShowcase,
  ]);

  // Idempotent automatic weekly prize code delivery when autoSendEnabled is active
  useEffect(() => {
    if (
      !isCloudAdmin ||
      !isVerifiedSession ||
      !firebaseUser ||
      !weeklyRewardConfig.autoSendEnabled
    ) {
      return;
    }
    const latestFinalized =
      [...weeklyTopConsumerArchives]
        .filter((a) => a.status === 'FINALIZED' && a.winners.length > 0)
        .sort((a, b) => b.weekId.localeCompare(a.weekId))[0] ?? null;
    if (!latestFinalized) return;

    const availableCodesCount = weeklyPrizeCodes.filter(
      (c) => c.status === 'AVAILABLE'
    ).length;
    if (availableCodesCount === 0) return;

    const deliveredIds = new Set(
      adminWeeklyDeliveries.map((d) => d.deliveryId)
    );
    const hasPendingWinner = latestFinalized.winners.some(
      (w) => !deliveredIds.has(`${latestFinalized.weekId}__${w.uid}`)
    );
    if (!hasPendingWinner) return;

    const dispatchSig = `${latestFinalized.weekId}|${availableCodesCount}|${adminWeeklyDeliveries.length}`;
    if (weeklyAutoDispatchSigRef.current === dispatchSig) return;
    weeklyAutoDispatchSigRef.current = dispatchSig;

    let cancelled = false;
    void executeWeeklyWinnerPrizeDeliveries({
      archive: latestFinalized,
      existingDeliveries: adminWeeklyDeliveries,
      prizeCodes: weeklyPrizeCodes,
      rewardConfig: weeklyRewardConfig,
      customers: adminCustomers,
      adminUid: firebaseUser.uid,
    }).then(async (result) => {
      if (cancelled || result.sentCount === 0) return;
      setAdminThreads(await loadLocalSupportThreads());
      onBriefNoticeRef.current(
        `تم إرسال كود جائزة الفائز الأسبوعي تلقائياً (${result.sentCount}) عبر صندوق الدعم وحساب الفائز.`
      );
    });

    return () => {
      cancelled = true;
    };
  }, [
    isCloudAdmin,
    isVerifiedSession,
    firebaseUser,
    weeklyRewardConfig,
    weeklyTopConsumerArchives,
    weeklyPrizeCodes,
    adminWeeklyDeliveries,
    adminCustomers,
    setAdminThreads,
  ]);

  // Admin Favorites (Local + Firestore sync) & Unseen Counters + Alert Log bootstrap
  useEffect(() => {
    if (!isCloudAdmin || !isVerifiedSession || !firebaseUser) {
      setPinnedAdminSections([]);
      setSectionUnseenCounts(createEmptyUnseenCounts());
      setNotificationLog([]);
      setActiveScreenNotification(null);
      notificationQueueRef.current = [];
      adminActivityBaselineRef.current = null;
      return;
    }
    const uid = firebaseUser.uid;
    adminBootstrapUntilRef.current = Date.now() + 1800;
    setPinnedAdminSections(loadLocalPinnedSections(uid));
    setSectionUnseenCounts(loadLocalSectionUnseenCounts(uid));
    setNotificationLog(loadLocalNotificationLog(uid));
    return subscribeAdminPinnedSections(uid, (remotePinned) => {
      setPinnedAdminSections(remotePinned);
    });
  }, [isCloudAdmin, isVerifiedSession, firebaseUser]);

  // Live incoming data detector across all Control Hub sections
  useEffect(() => {
    if (
      !isCloudAdmin ||
      !isVerifiedSession ||
      !firebaseUser ||
      !localStoreHydrated
    ) {
      return;
    }
    const isAdminSectionVisible =
      activeRoute === 'admin' && adminHubViewMode === 'section';
    const visibleSection = isAdminSectionVisible ? adminSection : null;
    const isWithinSilentBootstrap = Date.now() < adminBootstrapUntilRef.current;

    const diff = diffAdminSectionActivity({
      prevBaseline: isWithinSilentBootstrap
        ? null
        : adminActivityBaselineRef.current,
      prevUnseenCounts: adminUnseenCountsRef.current,
      input: {
        customers: adminCustomers,
        winners: gameWinners,
        prizes: prizeInventory,
        threads: adminThreads,
        ads: adminAds,
        wheelUpdatedAtMillis,
        dropdownUpdatedAtMillis,
        dbOpsLogs,
        pendingSyncCount,
        archivedWeekIds: weeklyTopConsumerArchives.map((a) => a.weekId),
      },
      activeSection: visibleSection,
      isAdminDashboardActive: isAdminSectionVisible,
    });

    adminActivityBaselineRef.current = diff.nextBaseline;
    setSectionUnseenCounts(diff.nextUnseenCounts);
    persistLocalSectionUnseenCounts(firebaseUser.uid, diff.nextUnseenCounts);

    if (diff.notifications.length > 0) {
      setNotificationLog((prevLog) => {
        const nextLog = appendNotificationLogEntries(
          prevLog,
          diff.notifications
        );
        persistLocalNotificationLog(firebaseUser.uid, nextLog);
        return nextLog;
      });
      notificationQueueRef.current.push(...diff.notifications);
      setActiveScreenNotification((current) => {
        if (current) return current;
        return notificationQueueRef.current.shift() ?? null;
      });
    }
  }, [
    isCloudAdmin,
    isVerifiedSession,
    firebaseUser,
    localStoreHydrated,
    adminCustomers,
    gameWinners,
    prizeInventory,
    adminThreads,
    adminAds,
    wheelUpdatedAtMillis,
    dropdownUpdatedAtMillis,
    dbOpsLogs,
    pendingSyncCount,
    weeklyTopConsumerArchives,
    activeRoute,
    adminHubViewMode,
    adminSection,
  ]);

  // Reconcile support inbox alerts and unseen counter continuously against true unread count
  useEffect(() => {
    if (!isCloudAdmin || !isVerifiedSession || !firebaseUser) return;
    const unreadSupportTotal = getTotalUnreadSupportCount(adminThreads);
    setSectionUnseenCounts((prev) => {
      if (prev.inbox === unreadSupportTotal) return prev;
      const synced: AdminSectionUnseenCounts = {
        ...prev,
        inbox: unreadSupportTotal,
      };
      persistLocalSectionUnseenCounts(firebaseUser.uid, synced);
      return synced;
    });

    const isViewingInbox =
      activeRoute === 'admin' &&
      adminHubViewMode === 'section' &&
      adminSection === 'inbox';
    if (unreadSupportTotal > 0 && !isViewingInbox) return;

    setNotificationLog((prevLog) => {
      const hasUnreadInboxLog = prevLog.some(
        (entry) => entry.sectionId === 'inbox' && !entry.isRead
      );
      if (!hasUnreadInboxLog) return prevLog;
      const nextLog = markSectionNotificationsRead(prevLog, 'inbox');
      persistLocalNotificationLog(firebaseUser.uid, nextLog);
      return nextLog;
    });

    notificationQueueRef.current = notificationQueueRef.current.filter(
      (item) => item.sectionId !== 'inbox'
    );
    setActiveScreenNotification((current) => {
      if (!current || current.sectionId !== 'inbox') return current;
      return notificationQueueRef.current.shift() ?? null;
    });

    if (unreadSupportTotal === 0) {
      AndroidBridge.clearSupportNotifications();
    }
  }, [
    isCloudAdmin,
    isVerifiedSession,
    firebaseUser,
    adminThreads,
    activeRoute,
    adminHubViewMode,
    adminSection,
  ]);

  // Auto-dismiss active screen notification & advance queue
  useEffect(() => {
    if (!activeScreenNotification) return;
    const timer = window.setTimeout(() => {
      const next = notificationQueueRef.current.shift() ?? null;
      setActiveScreenNotification(next);
    }, 5500);
    return () => window.clearTimeout(timer);
  }, [activeScreenNotification]);

  function dismissScreenNotification() {
    const next = notificationQueueRef.current.shift() ?? null;
    setActiveScreenNotification(next);
  }

  function openAdminSectionAndClear(section: AdminTabSection) {
    setAdminSection(section);
    setAdminHubViewMode('section');
    setActiveRoute('admin');
    setSectionUnseenCounts((prev) => {
      const cleared = clearSectionUnseenCount(prev, section);
      if (firebaseUser) {
        persistLocalSectionUnseenCounts(firebaseUser.uid, cleared);
      }
      return cleared;
    });
    if (section !== 'notifications') {
      setNotificationLog((prevLog) => {
        const nextLog = markSectionNotificationsRead(prevLog, section);
        if (firebaseUser) {
          persistLocalNotificationLog(firebaseUser.uid, nextLog);
        }
        return nextLog;
      });
    }
    notificationQueueRef.current = notificationQueueRef.current.filter(
      (item) => item.sectionId !== section
    );
    setActiveScreenNotification((current) => {
      if (!current || current.sectionId !== section) return current;
      return notificationQueueRef.current.shift() ?? null;
    });
    if (section === 'database-control') {
      void onRefreshDbMetrics();
    }
    scrollToTopInstant();
  }

  function handleMarkNotificationRead(entryId: string) {
    setNotificationLog((prevLog) => {
      const nextLog = markNotificationEntryRead(prevLog, entryId);
      if (firebaseUser) {
        persistLocalNotificationLog(firebaseUser.uid, nextLog);
      }
      return nextLog;
    });
  }

  function handleMarkAllNotificationsRead() {
    setNotificationLog((prevLog) => {
      const nextLog = markAllNotificationsRead(prevLog);
      if (firebaseUser) {
        persistLocalNotificationLog(firebaseUser.uid, nextLog);
      }
      return nextLog;
    });
    onBriefNoticeRef.current('تم تحديد جميع التنبيهات كمقروءة');
  }

  function handleResetAdminNotifications() {
    setNotificationLog([]);
    notificationQueueRef.current = [];
    setActiveScreenNotification(null);
    const clearedCounts = resetAllAdminUnseenCounts();
    setSectionUnseenCounts(clearedCounts);
    if (firebaseUser) {
      persistLocalNotificationLog(firebaseUser.uid, []);
      persistLocalSectionUnseenCounts(firebaseUser.uid, clearedCounts);
    }
    onBriefNoticeRef.current('تم تصفير سجل التنبيهات والعدادات بنجاح');
  }

  function handleTogglePinAdminSection(section: AdminTabSection) {
    const result = togglePinnedSection(
      pinnedAdminSections,
      section,
      MAX_PINNED_ADMIN_SECTIONS
    );
    if (result.action === 'limit-reached') {
      onBriefNoticeRef.current(
        `الحد الأقصى ${MAX_PINNED_ADMIN_SECTIONS} اختصارات مفضلة بالقائمة السفلية — أزل قسماً لتثبيت آخر`
      );
      return;
    }
    setPinnedAdminSections(result.next);
    const meta = ADMIN_SECTION_META_MAP[section];
    if (firebaseUser) {
      void saveAdminPinnedSections(firebaseUser.uid, result.next);
    }
    onBriefNoticeRef.current(
      result.action === 'pinned'
        ? `تم تثبيت «${meta.shortTitle}» في القائمة السفلية`
        : `تمت إزالة «${meta.shortTitle}» من القائمة السفلية`
    );
  }

  return {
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
  };
}
