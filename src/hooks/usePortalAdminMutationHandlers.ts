import type { Dispatch, SetStateAction } from 'react';
import type { User } from 'firebase/auth';
import type {
  AdminCustomerRecord,
  AdminTabSection,
  CustomerVoucherUsageRecord,
  GameWinnerRecord,
  PrizePoolCategory,
  PrizeVoucherRecord,
  PrizeVoucherStatus,
  AdminSupportThread,
  UserProfile,
  WeeklyTopConsumerArchiveRecord,
  WeeklyWinnerShowcaseConfig,
  WheelDeliveryStatus,
} from '../types/nitroFeatures';
import { SUPER_ADMIN_EMAIL } from '../utils/adminAuthLogic';
import { normalizeSupportAdminDisplayName } from '../utils/supportProfileLogic';
import {
  addBulkPrizeVouchersEncryptedDetailed,
  applyCustomerTombstone,
  decryptPrizeCodeLocally,
  deleteLocalPrizesByIds,
  deleteLocalWheelWinnersByIds,
  ensureLocalSupportThreadForCustomer,
  loadPendingSyncQueue,
  updateLocalPrizeStatus,
  updateLocalWinnerDeliveryStatus,
  upsertLocalCustomer,
} from '../services/localNitroDb';
import { syncAdminCustomerCloudUpdates } from '../services/nitroFirebaseService';
import { evaluateWinnerDualDeleteResult } from '../utils/adminHubLogic';
import { validateAdminCustomerEdit } from '../utils/adminManagementLogic';

export interface UsePortalAdminMutationHandlersParams {
  firebaseUser: User | null;
  isCloudAdmin: boolean;
  adminCustomers: AdminCustomerRecord[];
  prizeInventory: PrizeVoucherRecord[];
  setAdminCustomers: Dispatch<SetStateAction<AdminCustomerRecord[]>>;
  setAdminThreads: Dispatch<SetStateAction<AdminSupportThread[]>>;
  setGameWinners: Dispatch<SetStateAction<GameWinnerRecord[]>>;
  setPrizeInventory: Dispatch<SetStateAction<PrizeVoucherRecord[]>>;
  setCustomerVoucherUsages: Dispatch<SetStateAction<CustomerVoucherUsageRecord[]>>;
  setWeeklyTopConsumerArchives: Dispatch<SetStateAction<WeeklyTopConsumerArchiveRecord[]>>;
  setWeeklyWinnerShowcase: Dispatch<SetStateAction<WeeklyWinnerShowcaseConfig>>;
  setPendingSyncCount: Dispatch<SetStateAction<number>>;
  setUserProfile?: Dispatch<SetStateAction<UserProfile | null>>;
  onAdminDisplayNameChanged?: (nextName: string) => void;
  setAdminChatTarget: Dispatch<
    SetStateAction<{ uid: string; userName: string; userPhone: string } | null>
  >;
  openAdminSectionAndClear: (section: AdminTabSection) => void;
  hydrateFromLocalStore: () => Promise<void>;
  handleRefreshDbMetrics: () => Promise<void>;
  showBriefNotice: (msg: string) => void;
}

/**
 * Extracted Admin mutation handlers using on-demand dynamic imports for heavy
 * Admin-only cloud services so subscriber cold-start bundles stay lean.
 */
export function usePortalAdminMutationHandlers(
  params: UsePortalAdminMutationHandlersParams
) {
  const {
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
    onAdminDisplayNameChanged,
    setAdminChatTarget,
    openAdminSectionAndClear,
    hydrateFromLocalStore,
    handleRefreshDbMetrics,
    showBriefNotice,
  } = params;

  async function handleUpdateAdminCustomer(
    uid: string,
    updates: {
      fullName: string;
      email: string;
      phone: string;
      role: 'user' | 'admin';
      remainingAttempts: number;
    }
  ) {
    const check = validateAdminCustomerEdit(updates);
    if (!check.valid) throw new Error(check.error ?? 'بيانات غير صالحة');
    const existing = adminCustomers.find((c) => c.uid === uid);
    if (!existing) return;

    const normalizedNameLower = check.normalized.fullName.trim().toLowerCase();
    const normalizedPhone = check.normalized.phone.trim();
    const duplicateLocal = adminCustomers.find(
      (c) =>
        c.uid !== uid &&
        !c.isDeleted &&
        ((normalizedNameLower && c.fullName.trim().toLowerCase() === normalizedNameLower) ||
          (normalizedPhone && c.phone.trim() === normalizedPhone))
    );
    if (duplicateLocal) {
      throw new Error(
        duplicateLocal.fullName.trim().toLowerCase() === normalizedNameLower
          ? 'اسم المستخدم مسجل مسبقاً لحساب عميل آخر.'
          : 'رقم الهاتف مسجل مسبقاً لحساب عميل آخر.'
      );
    }

    const updatedRecord = {
      ...existing,
      ...check.normalized,
      totalAttempts: Math.max(
        existing.totalAttempts,
        check.normalized.remainingAttempts
      ),
      syncStatus: 'PENDING_SYNC' as const,
    };

    if (isCloudAdmin) {
      const cloudRes = await syncAdminCustomerCloudUpdates(uid, {
        fullName: check.normalized.fullName,
        prevName: existing.fullName,
        email: check.normalized.email,
        phone: check.normalized.phone,
        role: check.normalized.role,
        remainingAttempts: check.normalized.remainingAttempts,
      });
      if (cloudRes.conflictError) {
        throw new Error(cloudRes.conflictError);
      }

      const nextList = await upsertLocalCustomer(
        {
          ...updatedRecord,
          syncStatus: cloudRes.userUpdated ? 'SYNCED' : 'PENDING_SYNC',
        },
        !cloudRes.userUpdated
      );
      setAdminCustomers(nextList);

      const { syncPortalStateAfterCustomerRename } = await import(
        '../services/customerNameSyncService'
      );
      await syncPortalStateAfterCustomerRename({
        uid,
        fullName: check.normalized.fullName,
        prevName: existing.fullName,
        phone: check.normalized.phone,
        setAdminThreads,
        setGameWinners,
        setPrizeInventory,
        setCustomerVoucherUsages,
        setWeeklyTopConsumerArchives,
        setWeeklyWinnerShowcase,
      });

      const isEditedAdminAccount =
        check.normalized.role === 'admin' ||
        existing.role === 'admin' ||
        existing.email.trim().toLowerCase() === SUPER_ADMIN_EMAIL;
      if (isEditedAdminAccount) {
        onAdminDisplayNameChanged?.(
          normalizeSupportAdminDisplayName(check.normalized.fullName)
        );
        if (firebaseUser?.uid === uid) {
          setUserProfile?.((prev) =>
            prev
              ? {
                  ...prev,
                  fullName: check.normalized.fullName,
                  phone: check.normalized.phone,
                }
              : prev
          );
        }
      }

      if (cloudRes.updatedShowcase) {
        setWeeklyWinnerShowcase(cloudRes.updatedShowcase);
      }
      if (!cloudRes.userUpdated) {
        showBriefNotice(
          `تم تحديث حساب ${check.normalized.fullName} محلياً فقط، وتعذر الحفظ السحابي حالياً.`
        );
        return;
      }
      if (cloudRes.showcaseError || cloudRes.archiveSyncError) {
        showBriefNotice(
          `تم تحديث حساب ${check.normalized.fullName}، لكن تعذرت مزامنة سجل الفائز الأسبوعي سحابياً حالياً.`
        );
        return;
      }
      showBriefNotice(`تم تحديث ومزامنة بيانات حساب ${check.normalized.fullName}`);
      return;
    }

    const nextList = await upsertLocalCustomer(updatedRecord, true);
    setAdminCustomers(nextList);

    const { syncPortalStateAfterCustomerRename } = await import(
      '../services/customerNameSyncService'
    );
    await syncPortalStateAfterCustomerRename({
      uid,
      fullName: check.normalized.fullName,
      prevName: existing.fullName,
      phone: check.normalized.phone,
      setAdminThreads,
      setGameWinners,
      setPrizeInventory,
      setCustomerVoucherUsages,
      setWeeklyTopConsumerArchives,
      setWeeklyWinnerShowcase,
    });
    showBriefNotice(`تم تحديث بيانات حساب ${check.normalized.fullName} محلياً`);
  }

  async function handleDisableAdminCustomer(uid: string) {
    const { customers } = await applyCustomerTombstone({
      uid,
      action: 'DISABLE',
      actorUid: firebaseUser?.uid || 'mt-admin',
    });
    setAdminCustomers(customers);
    if (isCloudAdmin) {
      void syncAdminCustomerCloudUpdates(uid, { isDeleted: true });
    }
    showBriefNotice('تم تعطيل وأرشفة حساب العميل محلياً.');
  }

  async function handlePermanentDeleteAdminCustomer(uid: string) {
    const existingCustomer = adminCustomers.find((c) => c.uid === uid);
    const { customers } = await applyCustomerTombstone({
      uid,
      action: 'DELETE_PERMANENT',
      actorUid: firebaseUser?.uid || 'mt-admin',
    });
    setAdminCustomers(customers);
    if (isCloudAdmin) {
      try {
        const { permanentlyDeleteCustomerAndReleaseDevice } = await import(
          '../services/welcomePrizeAndDeviceService'
        );
        await permanentlyDeleteCustomerAndReleaseDevice({
          uid,
          fullName: existingCustomer?.fullName,
          phone: existingCustomer?.phone,
          deviceHash: existingCustomer?.deviceHash ?? null,
        });
        showBriefNotice(
          'تم حذف العميل نهائياً وتحرير معرف الجهاز للسماح بإعادة التسجيل مستقبلاً دون حظر.'
        );
      } catch {
        void syncAdminCustomerCloudUpdates(uid, { isDeleted: true });
        showBriefNotice(
          'تم حذف العميل محلياً وسيكتمل تحرير السجل السحابي فور عودة الاتصال.'
        );
      }
      return;
    }
    showBriefNotice('تم حذف العميل نهائياً مع تسجيل Tombstone لمنع عودته.');
  }

  async function handleDeleteWheelWinners(ids: string[]) {
    if (!isCloudAdmin) return;
    const cleanIds = Array.from(
      new Set(ids.map((id) => id.trim()).filter(Boolean))
    );
    if (cleanIds.length === 0) return;

    const actorUid = firebaseUser?.uid || 'mt-admin';
    let localDeletedOk = false;
    let localDeletedCount = 0;

    try {
      const localRes = await deleteLocalWheelWinnersByIds(
        cleanIds,
        actorUid,
        true
      );
      localDeletedOk = true;
      localDeletedCount = localRes.deletedCount;
      setGameWinners(localRes.winners);
    } catch {
      localDeletedOk = false;
    }

    const { deleteCloudWheelWinnersByIds, pullRemoteWinnerTombstones } =
      await import('../services/relaySyncService');
    const cloudRes = await deleteCloudWheelWinnersByIds(cleanIds, actorUid);
    if (isCloudAdmin && cloudRes.isOnline && cloudRes.confirmedIdsCount > 0) {
      void pullRemoteWinnerTombstones().catch(() => undefined);
    }
    setPendingSyncCount((await loadPendingSyncQueue()).length);
    await handleRefreshDbMetrics();

    const dualResult = evaluateWinnerDualDeleteResult({
      requestedCount: cleanIds.length,
      localDeletedOk,
      localDeletedCount,
      isOnline: cloudRes.isOnline,
      cloudConfirmedIdsCount: cloudRes.confirmedIdsCount,
      cloudPendingIdsCount: cloudRes.pendingIdsCount,
      cloudFailedIdsCount: cloudRes.failedIdsCount,
    });
    showBriefNotice(dualResult.messageAr);
  }

  async function handleUpdateWinnerDeliveryStatus(
    winId: string,
    status: WheelDeliveryStatus
  ) {
    const nextWinners = await updateLocalWinnerDeliveryStatus(winId, status);
    setGameWinners(nextWinners);
    const target = nextWinners.find((w) => w.id === winId);
    if (
      target?.prizeVoucherId &&
      (status === 'DELIVERED' || status === 'REDEEMED')
    ) {
      setPrizeInventory(
        await updateLocalPrizeStatus({
          id: target.prizeVoucherId,
          nextStatus: status,
        })
      );
      const { updateGamePrizeStatusInCloud } = await import(
        '../services/welcomePrizeAndDeviceService'
      );
      void updateGamePrizeStatusInCloud(target.prizeVoucherId, status);
    }
  }

  async function handleRevealPrizeCodeForAdmin(
    prizeVoucherId: string
  ): Promise<string | null> {
    if (!isCloudAdmin) return null;
    const item = prizeInventory.find((p) => p.id === prizeVoucherId);
    if (!item) return null;
    return decryptPrizeCodeLocally(item.encryptedCode);
  }

  async function handleBulkAddPrizes(
    validCodes: string[],
    prizeProfile: string,
    prizeCategory: PrizePoolCategory = 'GAME_PRIZE'
  ) {
    if (!isCloudAdmin) return;
    const { created, inventory: nextInventory } =
      await addBulkPrizeVouchersEncryptedDetailed({
        validCodes,
        prizeProfile,
        prizeCategory,
      });
    setPrizeInventory(nextInventory);

    const prizeService = await import(
      '../services/welcomePrizeAndDeviceService'
    );

    if (prizeCategory === 'NEW_USER_WELCOME') {
      try {
        const syncedCount = await prizeService.syncWelcomePrizeCodesToCloud({
          entries: created.map((pair) => ({
            id: pair.record.id,
            code: pair.rawCode,
            prizeProfile: pair.record.prizeProfile,
            createdAtMillis: pair.record.createdAtMillis,
          })),
        });
        showBriefNotice(
          syncedCount > 0
            ? `تمت إضافة ${validCodes.length} كود إلى مخزون جوائز المستخدمين الجدد ومزامنتها للإرسال التلقائي عبر الدعم.`
            : `تمت إضافة ${validCodes.length} كود إلى مخزون جوائز المستخدمين الجدد.`
        );
      } catch {
        showBriefNotice(
          `تم حفظ ${validCodes.length} كود لجوائز المستخدمين الجدد محلياً — يرجى التحقق من الاتصال للمزامنة السحابية.`
        );
      }
      return;
    }

    if (prizeCategory === 'PREDICTION_PRIZE') {
      try {
        const syncedCount = await prizeService.syncPredictionPrizeCodesToCloud({
          entries: created.map((pair) => ({
            id: pair.record.id,
            code: pair.rawCode,
            prizeProfile: pair.record.prizeProfile,
            createdAtMillis: pair.record.createdAtMillis,
          })),
        });
        showBriefNotice(
          syncedCount > 0
            ? `تمت إضافة ${validCodes.length} كرت إلى خزنة جوائز التوقعات ومزامنتها للاستبدال الفوري.`
            : `تمت إضافة ${validCodes.length} كرت إلى خزنة جوائز التوقعات.`
        );
      } catch {
        showBriefNotice(
          `تم حفظ ${validCodes.length} كرت لجوائز التوقعات محلياً — يرجى التحقق من الاتصال للمزامنة السحابية.`
        );
      }
      return;
    }

    const { fulfillBackordersAndPublishToCloud } = await import(
      '../services/nitroCardsService'
    );
    const fulfillment = await fulfillBackordersAndPublishToCloud().catch(
      () => ({ fulfilled: [], remainingPendingCount: 0 })
    );
    const fulfilledVoucherIds = new Set(
      fulfillment.fulfilled
        .map((item) => item.delivery.prizeId)
        .filter((id): id is string => Boolean(id))
    );
    const remainingAvailableEntries = created
      .filter((pair) => !fulfilledVoucherIds.has(pair.record.id))
      .map((pair) => ({
        id: pair.record.id,
        code: pair.rawCode,
        prizeProfile: pair.record.prizeProfile,
        createdAtMillis: pair.record.createdAtMillis,
      }));
    if (remainingAvailableEntries.length > 0) {
      await prizeService
        .syncGamePrizeCodesToCloud({
          entries: remainingAvailableEntries,
        })
        .catch(() => 0);
    }

    if (fulfillment.fulfilled.length > 0) {
      await hydrateFromLocalStore();
      showBriefNotice(
        `تمت إضافة ${validCodes.length} كرت لجوائز اللعبة وتسليم ${fulfillment.fulfilled.length} جائزة معلقة تلقائياً`
      );
      return;
    }
    showBriefNotice(
      `تمت إضافة ${validCodes.length} كرت مشفّر إلى مخزون الجوائز ومزامنتها للاستبدال الفوري`
    );
  }

  async function handleUpdatePrizeStatus(
    id: string,
    nextStatus: PrizeVoucherStatus
  ) {
    if (!isCloudAdmin) return;
    const target = prizeInventory.find((p) => p.id === id);
    setPrizeInventory(await updateLocalPrizeStatus({ id, nextStatus }));
    const prizeService = await import(
      '../services/welcomePrizeAndDeviceService'
    );
    if (target?.prizeCategory === 'NEW_USER_WELCOME') {
      void prizeService.updateWelcomePrizeStatusInCloud(id, nextStatus);
    } else if (target?.prizeCategory === 'PREDICTION_PRIZE') {
      void prizeService.updatePredictionPrizeStatusInCloud(id, nextStatus);
    } else {
      void prizeService.updateGamePrizeStatusInCloud(id, nextStatus);
    }
  }

  async function handleDeletePrizes(ids: string[]) {
    if (!isCloudAdmin) return;
    const welcomeIds = prizeInventory
      .filter(
        (p) => ids.includes(p.id) && p.prizeCategory === 'NEW_USER_WELCOME'
      )
      .map((p) => p.id);
    const predictionIds = prizeInventory
      .filter(
        (p) => ids.includes(p.id) && p.prizeCategory === 'PREDICTION_PRIZE'
      )
      .map((p) => p.id);
    const gamePrizeIds = prizeInventory
      .filter(
        (p) =>
          ids.includes(p.id) &&
          p.prizeCategory !== 'NEW_USER_WELCOME' &&
          p.prizeCategory !== 'PREDICTION_PRIZE'
      )
      .map((p) => p.id);
    const res = await deleteLocalPrizesByIds(ids);
    setPrizeInventory(res.inventory);
    setGameWinners(res.winners);
    const prizeService = await import(
      '../services/welcomePrizeAndDeviceService'
    );
    if (welcomeIds.length > 0) {
      void prizeService.deleteWelcomePrizeCodesFromCloud(welcomeIds);
    }
    if (predictionIds.length > 0) {
      void prizeService.deletePredictionPrizeCodesFromCloud(predictionIds);
    }
    if (gamePrizeIds.length > 0) {
      void prizeService.deleteGamePrizeCodesFromCloud(gamePrizeIds);
    }
    if (res.deletedCount > 0) {
      showBriefNotice(`تم حذف ${res.deletedCount} كود جائزة من المخزون`);
    }
  }

  async function handleOpenCustomerChat(cust: AdminCustomerRecord) {
    const nextThreads = await ensureLocalSupportThreadForCustomer({
      uid: cust.uid,
      userName: cust.fullName || 'مشترك نيترو',
      userPhone: cust.phone || '',
    });
    setAdminThreads(nextThreads);
    setAdminChatTarget({
      uid: cust.uid,
      userName: cust.fullName || 'مشترك نيترو',
      userPhone: cust.phone || '',
    });
    openAdminSectionAndClear('inbox');
  }

  return {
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
  };
}
