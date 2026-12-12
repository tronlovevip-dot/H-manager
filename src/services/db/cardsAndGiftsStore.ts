import type {
  AdminStockAlertRecord,
  NitroCardPendingOp,
  NitroPrizeBackorderRecord,
  NitroScratchCardRecord,
  NitroScratchRoundPublicState,
  PrizeVoucherRecord,
  UserMyPrizeRecord,
} from '../../types/nitroFeatures';
import { allocateWheelPrizeAtomically } from '../../utils/adminHubLogic';
import {
  buildRestockCustomerNotificationAr,
  NITRO_CARDS_WIN_MESSAGE_AR,
} from '../../utils/nitroCardsEngine';
import {
  broadcastSyncNotification,
  decryptPrizeCodeLocally,
  getAllFromStore,
  getOneFromStore,
  putManyInStore,
  putOneInStore,
} from './dbCore';
import { enqueueSyncEvent } from './syncQueueStore';
import { saveLocalSupportMessage } from './supportStore';

export async function saveLocalNitroCardRound(
  round: NitroScratchRoundPublicState
): Promise<void> {
  await putOneInStore('nitro_card_rounds', round);
}

export async function loadLocalNitroCardRound(
  roundId: string
): Promise<NitroScratchRoundPublicState | null> {
  return getOneFromStore<NitroScratchRoundPublicState>(
    'nitro_card_rounds',
    roundId
  );
}

export async function loadLatestLocalNitroCardRoundForUser(
  uid: string
): Promise<NitroScratchRoundPublicState | null> {
  const all = await getAllFromStore<NitroScratchRoundPublicState>(
    'nitro_card_rounds'
  );
  const mine = all
    .filter((r) => r.uid === uid)
    .sort((a, b) => b.createdAtMillis - a.createdAtMillis);
  return mine[0] ?? null;
}

export async function loadLocalNitroCardRoundsForUser(
  uid: string
): Promise<NitroScratchRoundPublicState[]> {
  const all = await getAllFromStore<NitroScratchRoundPublicState>(
    'nitro_card_rounds'
  );
  return all
    .filter((r) => r.uid === uid)
    .sort((a, b) => b.createdAtMillis - a.createdAtMillis);
}

export async function saveLocalNitroCardRecord(
  record: NitroScratchCardRecord
): Promise<void> {
  await putOneInStore('nitro_card_records', record);
}

export async function loadLocalNitroCardRecords(
  uid?: string
): Promise<NitroScratchCardRecord[]> {
  const all = await getAllFromStore<NitroScratchCardRecord>('nitro_card_records');
  const filtered = uid ? all.filter((r) => r.uid === uid) : all;
  return filtered.sort((a, b) => b.revealedAtMillis - a.revealedAtMillis);
}

export async function saveLocalNitroCardPendingOp(
  op: NitroCardPendingOp
): Promise<void> {
  await putOneInStore('nitro_card_pending_ops', op);
}

export async function loadLocalNitroCardPendingOps(
  uid?: string
): Promise<NitroCardPendingOp[]> {
  const all = await getAllFromStore<NitroCardPendingOp>('nitro_card_pending_ops');
  const filtered = uid ? all.filter((op) => op.uid === uid) : all;
  return filtered.sort((a, b) => a.createdAtMillis - b.createdAtMillis);
}

export async function saveLocalPrizeBackorder(
  backorder: NitroPrizeBackorderRecord
): Promise<void> {
  await putOneInStore('prize_backorders', backorder);
  broadcastSyncNotification('PRIZE_BACKORDER_UPDATED');
}

export async function loadLocalPrizeBackorders(): Promise<
  NitroPrizeBackorderRecord[]
> {
  const all = await getAllFromStore<NitroPrizeBackorderRecord>('prize_backorders');
  return all.sort((a, b) => a.createdAtMillis - b.createdAtMillis);
}

export async function saveLocalUserMyPrize(
  prize: UserMyPrizeRecord
): Promise<void> {
  const existing = await getOneFromStore<UserMyPrizeRecord>(
    'user_my_prizes',
    prize.prizeDeliveryId
  ).catch(() => null);
  const merged: UserMyPrizeRecord = existing?.hiddenByCustomer
    ? {
        ...prize,
        hiddenByCustomer: true,
        hiddenAtMillis:
          existing.hiddenAtMillis ?? prize.hiddenAtMillis ?? Date.now(),
      }
    : prize;
  await putOneInStore('user_my_prizes', merged);
  broadcastSyncNotification('MY_PRIZE_DELIVERED');
}

export async function loadLocalUserMyPrizes(
  uid?: string
): Promise<UserMyPrizeRecord[]> {
  const all = await getAllFromStore<UserMyPrizeRecord>('user_my_prizes');
  const filtered = uid ? all.filter((p) => p.uid === uid) : all;
  return filtered.sort((a, b) => b.deliveredAtMillis - a.deliveredAtMillis);
}

export async function saveLocalAdminStockAlert(
  alert: AdminStockAlertRecord
): Promise<void> {
  await putOneInStore('admin_stock_alerts', alert);
  broadcastSyncNotification('ADMIN_STOCK_ALERT');
}

export async function loadLocalAdminStockAlerts(): Promise<
  AdminStockAlertRecord[]
> {
  const all = await getAllFromStore<AdminStockAlertRecord>('admin_stock_alerts');
  return all.sort((a, b) => b.createdAtMillis - a.createdAtMillis);
}

export async function resolveAllOpenAdminStockAlerts(): Promise<void> {
  const alerts = await loadLocalAdminStockAlerts();
  const now = Date.now();
  const toResolve = alerts
    .filter((a) => !a.resolved)
    .map((a) => ({
      ...a,
      resolved: true,
      resolvedAtMillis: now,
    }));
  if (toResolve.length > 0) {
    await putManyInStore('admin_stock_alerts', toResolve);
    broadcastSyncNotification('ADMIN_STOCK_ALERT_RESOLVED');
  }
}

export interface AutoFulfilledBackorderReceipt {
  backorder: NitroPrizeBackorderRecord;
  delivery: UserMyPrizeRecord;
  notificationMessageAr: string;
}

async function loadInventorySorted(): Promise<PrizeVoucherRecord[]> {
  const list = await getAllFromStore<PrizeVoucherRecord>(
    'prize_vouchers_encrypted'
  );
  return list.sort((a, b) => b.createdAtMillis - a.createdAtMillis);
}

/**
 * Automatically fulfills oldest pending out-of-stock backorders (FIFO) when Admin adds new prize vouchers.
 */
export async function autoFulfillLocalBackordersAfterRestock(): Promise<{
  fulfilled: AutoFulfilledBackorderReceipt[];
  remainingPendingCount: number;
}> {
  const backorders = await loadLocalPrizeBackorders();
  const pending = backorders
    .filter((b) => b.status === 'PENDING_STOCK')
    .sort(
      (a, b) =>
        a.createdAtMillis - b.createdAtMillis || a.cardId.localeCompare(b.cardId)
    );

  if (pending.length === 0) {
    const inv = await loadInventorySorted();
    if (inv.some((p) => p.status === 'AVAILABLE')) {
      await resolveAllOpenAdminStockAlerts();
    }
    return { fulfilled: [], remainingPendingCount: 0 };
  }

  const fulfilled: AutoFulfilledBackorderReceipt[] = [];
  const now = Date.now();

  for (const bo of pending) {
    const current = await loadInventorySorted();
    const { allocated } = allocateWheelPrizeAtomically({
      inventory: current,
      winnerUid: bo.uid,
      winnerName: bo.userName || 'مشترك نيترو',
      winRecordId: bo.cardId,
      preferredPrizeProfile: bo.prizeProfile,
    });
    if (!allocated) {
      break;
    }
    await putOneInStore('prize_vouchers_encrypted', allocated);
    const decryptedCode = await decryptPrizeCodeLocally(allocated.encryptedCode);
    if (!decryptedCode) {
      break;
    }

    const updatedBackorder: NitroPrizeBackorderRecord = {
      ...bo,
      status: 'FULFILLED',
      fulfilledAtMillis: now,
      fulfilledPrizeId: allocated.id,
      fulfilledMaskedCode: allocated.maskedCode,
      customerNotifiedAtMillis: now,
    };
    await putOneInStore('prize_backorders', updatedBackorder);

    const delivery: UserMyPrizeRecord = {
      prizeDeliveryId: bo.cardId,
      uid: bo.uid,
      cardId: bo.cardId,
      roundId: bo.roundId,
      prizeId: allocated.id,
      prizeProfile: allocated.prizeProfile,
      prizeCode: decryptedCode,
      maskedCode: allocated.maskedCode,
      sourceGame: 'NITRO_CARDS',
      status: 'DELIVERED',
      awardedAtMillis: bo.createdAtMillis,
      deliveredAtMillis: now,
      acknowledgedAtMillis: null,
      fulfilledFromBackorder: true,
    };
    await saveLocalUserMyPrize(delivery);

    const existingCard = await getOneFromStore<NitroScratchCardRecord>(
      'nitro_card_records',
      bo.cardId
    );
    if (existingCard) {
      await putOneInStore('nitro_card_records', {
        ...existingCard,
        outcome: 'WIN',
        prizeId: delivery.prizeId,
        prizeProfile: delivery.prizeProfile,
        prizeCode: delivery.prizeCode,
        maskedPrizeCode: delivery.maskedCode,
        statusMessageAr: NITRO_CARDS_WIN_MESSAGE_AR,
      });
    }

    await enqueueSyncEvent('MY_PRIZE_DELIVERED', {
      ...delivery,
      freeVoucher: delivery.prizeCode,
    });

    const notificationMessageAr = buildRestockCustomerNotificationAr({
      prizeProfile: delivery.prizeProfile,
      maskedCode: delivery.maskedCode,
    });
    await saveLocalSupportMessage({
      threadUid: bo.uid,
      userName: bo.userName || 'مشترك نيترو',
      userPhone: bo.userPhone || '',
      message: {
        id: `msg_prize_${bo.cardId}`,
        senderId: 'mt-admin',
        isAdmin: true,
        text: notificationMessageAr,
        timestampMillis: now,
        deliveryStatus: 'PENDING_SEND',
        syncState: 'LOCAL',
      },
      incrementUnreadForAdmin: false,
      queueForSync: true,
    });

    fulfilled.push({
      backorder: updatedBackorder,
      delivery,
      notificationMessageAr,
    });
  }

  const afterBackorders = await loadLocalPrizeBackorders();
  const remainingPendingCount = afterBackorders.filter(
    (b) => b.status === 'PENDING_STOCK'
  ).length;
  const invAfter = await loadInventorySorted();
  if (
    remainingPendingCount === 0 &&
    invAfter.some((p) => p.status === 'AVAILABLE')
  ) {
    await resolveAllOpenAdminStockAlerts();
  }

  return { fulfilled, remainingPendingCount };
}
