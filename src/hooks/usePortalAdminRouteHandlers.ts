import type { Dispatch, SetStateAction } from 'react';
import type { User } from 'firebase/auth';
import type { HotspotConfig } from '../types/hotspot';
import type {
  AdminCustomerRecord,
  AdminSupportThread,
  CustomerVoucherUsageRecord,
  WeeklyCompetitionResetState,
  WeeklyPrizeCodeRecord,
  WeeklyTopConsumerArchiveRecord,
  WeeklyWinnerDeliveryRecord,
  WeeklyWinnerRewardConfig,
  WeeklyWinnerShowcaseConfig,
  WheelGovernanceConfig,
} from '../types/nitroFeatures';
import {
  executeMasterDatabaseReset,
  loadLocalSupportThreads,
  restoreEncryptedMasterBackup,
  runLocalDbCleanup,
  saveLocalWeeklyTopConsumerArchive,
  setRelayTtlHours,
} from '../services/localNitroDb';
import {
  cleanupAckedAndExpiredRelayDocs,
  cleanupVerifiedLegacyFirestoreCollections,
  migrateLegacyFirestoreToLocalMaster,
  publishResetEpochToCloud,
} from '../services/relaySyncService';
import { saveWheelGovernanceConfig } from '../services/wheelControlService';
import {
  persistLocalHotspotConfig,
  savePortalContentConfig,
} from '../services/portalContentService';
import {
  applyDropdownContentToConfig,
  type PortalDropdownContentConfig,
} from '../utils/dropdownContentLogic';
import {
  autoFinalizeEndedWeeksIfNeeded,
  commitAuditedWeeklyArchiveCorrection,
  fetchWeeklyTopConsumerArchivesOnce,
  persistWeeklyArchiveToCloud,
} from '../services/weeklyTopConsumersService';
import {
  applyAuditedCustomerRenameToWeeklyArchive,
  applyCanonicalCustomerNamesToWeeklyArchives,
  buildCustomerNameMap,
} from '../utils/customerNameSyncLogic';
import {
  applyAuditedArchiveCorrection,
  buildRolloverWeeklyCompetitionReset,
  buildWeeklyArchiveRecord,
  buildWeeklyCompetitionResetBaseline,
  computeWeeklyTopConsumers,
  getAdenWeekWindowForMillis,
} from '../utils/topConsumersLogic';
import {
  addBulkWeeklyPrizeCodes,
  deleteWeeklyPrizeCode,
  executeWeeklyWinnerPrizeDeliveries,
  saveWeeklyCompetitionReset,
  saveWeeklyWinnerRewardConfig,
  saveWeeklyWinnerShowcase,
} from '../services/weeklyWinnerRewardsService';

interface UsePortalAdminRouteHandlersParams {
  firebaseUser: User | null;
  isCloudAdmin: boolean;
  activeVoucherUsername: string;
  initialConfig: HotspotConfig;
  adminCustomers: AdminCustomerRecord[];
  customerVoucherUsages: CustomerVoucherUsageRecord[];
  weeklyTopConsumerArchives: WeeklyTopConsumerArchiveRecord[];
  weeklyWinnerShowcase: WeeklyWinnerShowcaseConfig;
  weeklyRewardConfig: WeeklyWinnerRewardConfig;
  weeklyCompetitionReset: WeeklyCompetitionResetState;
  weeklyPrizeCodes: WeeklyPrizeCodeRecord[];
  adminWeeklyDeliveries: WeeklyWinnerDeliveryRecord[];
  setIsDbControlBusy: Dispatch<SetStateAction<boolean>>;
  setRemoteWheelGovernance: Dispatch<SetStateAction<WheelGovernanceConfig | null>>;
  setPortalContentOverride: Dispatch<SetStateAction<PortalDropdownContentConfig | null>>;
  setWeeklyWinnerShowcase: Dispatch<SetStateAction<WeeklyWinnerShowcaseConfig>>;
  setWeeklyRewardConfig: Dispatch<SetStateAction<WeeklyWinnerRewardConfig>>;
  setWeeklyCompetitionReset: Dispatch<SetStateAction<WeeklyCompetitionResetState>>;
  setWeeklyTopConsumerArchives: Dispatch<SetStateAction<WeeklyTopConsumerArchiveRecord[]>>;
  setTopConsumersLastUpdatedAtMillis: Dispatch<SetStateAction<number>>;
  setAdminThreads: Dispatch<SetStateAction<AdminSupportThread[]>>;
  hydrateFromLocalStore: () => Promise<void>;
  handleRefreshDbMetrics: () => Promise<void>;
  triggerLiveHybridSync: (silent?: boolean) => Promise<void>;
  onUpdateConfig?: (next: HotspotConfig) => void;
  showBriefNotice: (msg: string) => void;
}

export function usePortalAdminRouteHandlers(params: UsePortalAdminRouteHandlersParams) {
  const {
    firebaseUser,
    isCloudAdmin,
    activeVoucherUsername,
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
  } = params;

  async function onManualCleanup25Percent() {
    setIsDbControlBusy(true);
    try {
      const res = await runLocalDbCleanup({
        mode: 'manual_cleanup',
        reason: 'تنظيف يدوي بأمر المدير MT (أقدم 25%)',
        activeVoucherCode: activeVoucherUsername || undefined,
      });
      await hydrateFromLocalStore();
      await handleRefreshDbMetrics();
      showBriefNotice(
        res.deletedCount > 0
          ? `تم حذف ${res.deletedCount} سجل قديم وتلخيص البيانات`
          : 'لا توجد سجلات استهلاك قديمة قابلة للتنظيف حالياً'
      );
    } finally {
      setIsDbControlBusy(false);
    }
  }

  async function onCleanupRelayDocs() {
    setIsDbControlBusy(true);
    try {
      const res = await cleanupAckedAndExpiredRelayDocs();
      await hydrateFromLocalStore();
      await handleRefreshDbMetrics();
      showBriefNotice(`تم حذف ${res.deletedCount} وثيقة مؤقتة من Relay`);
    } finally {
      setIsDbControlBusy(false);
    }
  }

  async function onUpdateRelayTtlHours(hours: number) {
    await setRelayTtlHours(hours);
    await handleRefreshDbMetrics();
    showBriefNotice(`تم ضبط TTL على ${hours} ساعة`);
  }

  async function onRestoreEncryptedBackup(raw: string, pass: string) {
    const res = await restoreEncryptedMasterBackup(raw, pass);
    await hydrateFromLocalStore();
    await handleRefreshDbMetrics();
    return res;
  }

  async function onExecuteMasterReset() {
    const res = await executeMasterDatabaseReset();
    if (firebaseUser && isCloudAdmin) {
      await publishResetEpochToCloud(firebaseUser.uid, res.newResetEpoch);
    }
    await hydrateFromLocalStore();
    await handleRefreshDbMetrics();
  }

  async function onRunLegacyMigration() {
    const res = await migrateLegacyFirestoreToLocalMaster();
    await hydrateFromLocalStore();
    await handleRefreshDbMetrics();
    return res;
  }

  async function onCleanupLegacyFirestore() {
    const res = await cleanupVerifiedLegacyFirestoreCollections();
    await handleRefreshDbMetrics();
    return res;
  }

  async function onSaveWheelGovernance(nextGov: WheelGovernanceConfig) {
    await saveWheelGovernanceConfig(nextGov, firebaseUser?.uid || 'mt-admin');
    setRemoteWheelGovernance(nextGov);
    showBriefNotice('تم حفظ إعدادات بطائق نيترو ومزامنتها مع الخادم.');
  }

  async function onSaveDropdownContent(nextContent: PortalDropdownContentConfig) {
    const saved = await savePortalContentConfig(nextContent, firebaseUser?.uid);
    setPortalContentOverride(saved);
    const merged = applyDropdownContentToConfig(initialConfig, saved);
    persistLocalHotspotConfig(merged);
    onUpdateConfig?.(merged);
    showBriefNotice('تم حفظ تعديلات القائمة المنسدلة ومزامنتها سحابياً.');
  }

  async function onToggleHomeWinnerVisibility(nextVisible: boolean) {
    const latestFinalized =
      [...weeklyTopConsumerArchives]
        .filter((a) => a.status === 'FINALIZED' && a.winners.length > 0)
        .sort((a, b) => b.weekId.localeCompare(a.weekId))[0] ?? null;
    const saved = await saveWeeklyWinnerShowcase({
      latestFinalizedArchive: latestFinalized,
      isVisible: nextVisible,
      adminUid: firebaseUser?.uid || 'mt-admin',
    });
    setWeeklyWinnerShowcase(saved);
    showBriefNotice(
      nextVisible
        ? 'تم إظهار اسم الفائز الأسبوعي في الصفحة الرئيسية.'
        : 'تم إخفاء اسم الفائز الأسبوعي من الصفحة الرئيسية.'
    );
  }

  async function onSaveWeeklyRewardConfig(
    nextCfg: Omit<WeeklyWinnerRewardConfig, 'updatedAtMillis' | 'updatedByUid'>
  ) {
    const saved = await saveWeeklyWinnerRewardConfig({
      ...nextCfg,
      adminUid: firebaseUser?.uid || 'mt-admin',
    });
    setWeeklyRewardConfig(saved);
    showBriefNotice(
      saved.autoSendEnabled
        ? 'تم تفعيل الإرسال التلقائي لكود جائزة الفائز الأسبوعي.'
        : 'تم حفظ إعدادات جائزة الفائز الأسبوعي.'
    );
  }

  async function onAddWeeklyPrizeCodes(rawText: string, label: string) {
    const res = await addBulkWeeklyPrizeCodes({
      rawText,
      label,
      existingCodes: weeklyPrizeCodes,
      adminUid: firebaseUser?.uid || 'mt-admin',
    });
    if (res.addedCount > 0) {
      showBriefNotice(
        `تمت إضافة ${res.addedCount} كود إلى صندوق جوائز الفائز الأسبوعي.`
      );
    }
    return res;
  }

  async function onDeleteWeeklyPrizeCode(codeId: string) {
    await deleteWeeklyPrizeCode(codeId);
    showBriefNotice('تم حذف الكود من صندوق الجوائز.');
  }

  async function onSendWeeklyPrizeNow(archive: WeeklyTopConsumerArchiveRecord) {
    const res = await executeWeeklyWinnerPrizeDeliveries({
      archive,
      existingDeliveries: adminWeeklyDeliveries,
      prizeCodes: weeklyPrizeCodes,
      rewardConfig: weeklyRewardConfig,
      customers: adminCustomers,
      adminUid: firebaseUser?.uid || 'mt-admin',
      ignoreAutoSendFlag: true,
    });
    if (res.sentCount > 0) {
      setAdminThreads(await loadLocalSupportThreads());
      showBriefNotice(`تم إرسال كود الجائزة إلى ${res.sentCount} فائز بنجاح.`);
    }
    return {
      sentCount: res.sentCount,
      outOfStockCount: res.outOfStockCount,
    };
  }

  async function onRefreshTopConsumers() {
    await triggerLiveHybridSync(false);
    const fetched = await fetchWeeklyTopConsumerArchivesOnce();
    const finalized = await autoFinalizeEndedWeeksIfNeeded({
      customers: adminCustomers,
      customerVoucherUsages,
      existingArchives: fetched,
      adminUid: firebaseUser?.uid || 'mt-admin',
    });
    const nameByUid = buildCustomerNameMap(adminCustomers);
    const canonicalArchives = applyCanonicalCustomerNamesToWeeklyArchives(
      finalized.archives,
      nameByUid
    );
    setWeeklyTopConsumerArchives(canonicalArchives);
    setTopConsumersLastUpdatedAtMillis(Date.now());
    const rawLatestFinalized =
      [...finalized.archives]
        .filter((a) => a.status === 'FINALIZED' && a.winners.length > 0)
        .sort((a, b) => b.weekId.localeCompare(a.weekId))[0] ?? null;
    if (rawLatestFinalized) {
      const actorUid = firebaseUser?.uid || 'mt-admin';
      const auditedLatest = applyAuditedCustomerRenameToWeeklyArchive(
        rawLatestFinalized,
        nameByUid,
        actorUid
      );
      if (auditedLatest !== rawLatestFinalized) {
        await persistWeeklyArchiveToCloud(auditedLatest, actorUid).catch(() => undefined);
      }
      const synced = await saveWeeklyWinnerShowcase({
        latestFinalizedArchive: auditedLatest,
        isVisible: weeklyWinnerShowcase.isVisible,
        adminUid: actorUid,
      });
      setWeeklyWinnerShowcase(synced);
      const currentWindow = getAdenWeekWindowForMillis(Date.now());
      if (
        auditedLatest.weekId < currentWindow.weekId &&
        weeklyCompetitionReset.activeWeekId !== currentWindow.weekId
      ) {
        const rollover = buildRolloverWeeklyCompetitionReset({
          nextWeekWindow: currentWindow,
          announcedWeekId: auditedLatest.weekId,
          previousResetRoundNumber: weeklyCompetitionReset.resetRoundNumber,
          nowMillis: Date.now(),
          actorUid,
        });
        const savedReset = await saveWeeklyCompetitionReset({
          resetState: rollover,
          adminUid: actorUid,
        });
        setWeeklyCompetitionReset(savedReset);
      }
    }
    showBriefNotice('تم تحديث إحصائيات أفضل العملاء وأرشيف الفائزين الأسبوعي.');
  }

  async function onAnnounceWeeklyWinnerAndResetContestants(): Promise<{
    ok: boolean;
    winnerNames: string[];
    resetAtMillis: number;
  }> {
    const actorUid = firebaseUser?.uid || 'mt-admin';
    const nowMillis = Date.now();
    const currentWindow = getAdenWeekWindowForMillis(nowMillis);
    const nameByUid = buildCustomerNameMap(adminCustomers);
    const computed = computeWeeklyTopConsumers({
      window: currentWindow,
      customers: adminCustomers,
      customerVoucherUsages,
      nowMillis,
      competitionReset: weeklyCompetitionReset,
    });

    if (computed.winners.length === 0 || computed.totalWeeklyBytes <= 0) {
      showBriefNotice('لا يوجد متسابقون باستهلاك نشط حالياً لإعلان الفائز وتصفير الجولة.');
      return { ok: false, winnerNames: [], resetAtMillis: 0 };
    }

    const existingCurrentArchive = weeklyTopConsumerArchives.find(
      (a) => a.weekId === currentWindow.weekId && a.status === 'FINALIZED'
    );

    const finalizedRecord = existingCurrentArchive
      ? applyAuditedArchiveCorrection({
          archived: existingCurrentArchive,
          recomputed: computed,
          actorUid,
          reason: 'إعلان فائز أسبوعي جديد وتصفير استهلاك المتسابقين',
          correctedAtMillis: nowMillis,
        })
      : buildWeeklyArchiveRecord({
          computed,
          status: 'FINALIZED',
          finalizedAtMillis: nowMillis,
          correctionLogs: [],
          updatedByUid: actorUid,
          updatedAtMillis: nowMillis,
        });

    const [canonicalFinalized] = applyCanonicalCustomerNamesToWeeklyArchives(
      [finalizedRecord],
      nameByUid
    );

    await saveLocalWeeklyTopConsumerArchive(canonicalFinalized);
    await persistWeeklyArchiveToCloud(canonicalFinalized, actorUid).catch(
      () => undefined
    );

    const updatedArchives = [
      canonicalFinalized,
      ...weeklyTopConsumerArchives.filter((a) => a.weekId !== canonicalFinalized.weekId),
    ].sort((a, b) => b.weekId.localeCompare(a.weekId));
    setWeeklyTopConsumerArchives(updatedArchives);

    const syncedShowcase = await saveWeeklyWinnerShowcase({
      latestFinalizedArchive: canonicalFinalized,
      isVisible: weeklyWinnerShowcase.isVisible,
      adminUid: actorUid,
    });
    setWeeklyWinnerShowcase(syncedShowcase);

    // Snapshot contestant-only baseline so all contestants' competition consumption
    // drops immediately to 0 MB while personal customer totals & vouchers remain untouched.
    const nextResetBaseline = buildWeeklyCompetitionResetBaseline({
      window: currentWindow,
      customers: adminCustomers,
      customerVoucherUsages,
      announcedWeekId: currentWindow.weekId,
      resetAtMillis: nowMillis,
      previousResetRoundNumber: weeklyCompetitionReset.resetRoundNumber,
      actorUid,
    });
    const savedReset = await saveWeeklyCompetitionReset({
      resetState: nextResetBaseline,
      adminUid: actorUid,
    });
    setWeeklyCompetitionReset(savedReset);
    setTopConsumersLastUpdatedAtMillis(nowMillis);

    const winnerNames = canonicalFinalized.winners.map((w) => w.customerName);
    showBriefNotice(
      `تم إعلان الفائز (${winnerNames.join(' & ')}) وتصفير استهلاك المتسابقين فقط لبدء الاحتساب الأسبوعي من الصفر.`
    );
    return {
      ok: true,
      winnerNames,
      resetAtMillis: savedReset.resetAtMillis,
    };
  }

  async function onApplyWeeklyArchiveCorrection(
    archived: WeeklyTopConsumerArchiveRecord,
    reason: string
  ) {
    const corrected = await commitAuditedWeeklyArchiveCorrection({
      archived,
      customers: adminCustomers,
      customerVoucherUsages,
      reason,
      actorUid: firebaseUser?.uid || 'mt-admin',
    });
    const updatedArchives = [
      corrected,
      ...weeklyTopConsumerArchives.filter((a) => a.weekId !== corrected.weekId),
    ].sort((a, b) => b.weekId.localeCompare(a.weekId));
    setWeeklyTopConsumerArchives(updatedArchives);
    setTopConsumersLastUpdatedAtMillis(Date.now());
    const latestFinalized =
      updatedArchives.filter(
        (a) => a.status === 'FINALIZED' && a.winners.length > 0
      )[0] ?? null;
    if (latestFinalized && latestFinalized.weekId === corrected.weekId) {
      const synced = await saveWeeklyWinnerShowcase({
        latestFinalizedArchive: latestFinalized,
        isVisible: weeklyWinnerShowcase.isVisible,
        adminUid: firebaseUser?.uid || 'mt-admin',
      });
      setWeeklyWinnerShowcase(synced);
    }
    showBriefNotice('تم اعتماد التصحيح الموثّق وحفظه في سجل الفائزين الأسبوعي.');
  }

  return {
    onManualCleanup25Percent,
    onCleanupRelayDocs,
    onUpdateRelayTtlHours,
    onRestoreEncryptedBackup,
    onExecuteMasterReset,
    onRunLegacyMigration,
    onCleanupLegacyFirestore,
    onSaveWheelGovernance,
    onSaveDropdownContent,
    onToggleHomeWinnerVisibility,
    onSaveWeeklyRewardConfig,
    onAddWeeklyPrizeCodes,
    onDeleteWeeklyPrizeCode,
    onSendWeeklyPrizeNow,
    onRefreshTopConsumers,
    onAnnounceWeeklyWinnerAndResetContestants,
    onApplyWeeklyArchiveCorrection,
  };
}
