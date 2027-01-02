import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import type {
  AdminCustomerRecord,
  AdminStockAlertRecord,
  ChatMessage,
  ClientSyncReport,
  DailyUsagePoint,
  GameWinnerRecord,
  LegacyMigrationCounts,
  LegacyMigrationSummary,
  NitroPrizeBackorderRecord,
  NitroScratchCardRecord,
  RelayMonitorSummary,
  SyncRelayEnvelope,
  SyncRelayEventType,
  SyncRelayLifecycleStatus,
  TombstoneEvent,
  UsedVoucherRecord,
  UsedVoucherSessionRecord,
  UserMyPrizeRecord,
  WinnerTombstoneRecord,
} from '../types/nitroFeatures';
import {
  buildAdminStockOutAlertMessageAr,
  buildRestockCustomerNotificationAr,
  NITRO_CARDS_WIN_MESSAGE_AR,
} from '../utils/nitroCardsEngine';
import {
  isAdminAccountRecord,
  mergeCloudUserDocIntoAdminCustomer,
} from '../utils/adminHubLogic';
import { reconcileCloudThreadUnreadByAdmin } from '../utils/adminManagementLogic';
import {
  compactRelayPayloadJson,
  estimateJsonUtf8Bytes,
  shouldAcceptIncomingRelayEvent,
  verifyLegacyMigrationIntegrity,
} from '../utils/hybridSyncLogic';
import { auth, db } from './firebaseClient';
import { adminPublishFulfilledPrizeToCloud } from './nitroCardsService';
import { propagateCustomerNameLocally } from './customerNameSyncService';
import {
  allocatePrizeForWheelWin,
  appendDbOperationLog,
  applyCustomerTombstone,
  applyIncomingWinnerTombstones,
  checkAndEnforce900MbCap,
  deleteSyncQueueItem,
  deleteSyncQueueItemsBySafeEventId,
  enqueueSyncEvent,
  getActiveResetEpoch,
  getLegacySyncCounts,
  getNextSyncSequence,
  getOrCreateLocalDeviceId,
  getRelayTtlHours,
  getSettingValue,
  isWinnerTombstoned,
  loadAllSyncQueueItems,
  loadLocalCustomers,
  loadLocalNitroCardRecords,
  loadLocalPrizeBackorders,
  loadLocalSupportThreads,
  loadLocalUsedVouchers,
  loadLocalVoucherSessions,
  loadLocalWinners,
  loadPendingSyncQueue,
  loadPendingWinnerCloudDeleteTombstones,
  loadProcessedEventIds,
  markSyncQueueItemFailed,
  markSyncQueueItemSynced,
  measureLocalDbSizeSummary,
  recordDbSizeHistorySnapshot,
  recordProcessedEvent,
  saveLocalAdminStockAlert,
  saveLocalDailyUsagePoint,
  saveLocalNitroCardRecord,
  saveLocalPrizeBackorder,
  saveLocalSupportMessage,
  saveLocalUsedVouchers,
  saveLocalUserMyPrize,
  saveLocalVoucherSessions,
  saveLocalWinner,
  setActiveResetEpoch,
  setLocalThreadHiddenState,
  setLocalThreadUnreadByAdmin,
  setSettingValue,
  toSafeRelayEventId,
  updateLocalThreadCustomerInfo,
  updateLocalThreadReadStatus,
  updateWinnerTombstoneCloudState,
  upsertLocalCustomer,
  upsertLocalCustomerVoucherUsage,
  type SyncQueueItem,
} from './localNitroDb';

function mapQueueKindToRelayEventType(kind: SyncQueueItem['kind']): SyncRelayEventType {
  switch (kind) {
    case 'CUSTOMER_SNAPSHOT':
      return 'CUSTOMER_UPSERT';
    case 'SUPPORT_MESSAGE':
      return 'SUPPORT_MESSAGE';
    case 'WHEEL_WIN':
      return 'WHEEL_WIN';
    case 'NITRO_CARD_WIN':
      return 'NITRO_CARD_WIN';
    case 'TOMBSTONE':
      return 'TOMBSTONE';
    case 'MESSAGE_STATUS':
      return 'SUPPORT_READ_RECEIPT';
    case 'VOUCHER_LOGIN_RECORDED':
      return 'VOUCHER_LOGIN_RECORDED';
    case 'DAILY_USAGE_DELTA':
      return 'DAILY_USAGE_DELTA';
    case 'PRIZE_ASSIGNMENT':
      return 'PRIZE_ASSIGNMENT';
    case 'MY_PRIZE_DELIVERED':
      return 'MY_PRIZE_DELIVERED';
    case 'PRIZE_STOCK_OUT_ALERT':
      return 'PRIZE_STOCK_OUT_ALERT';
    case 'WINNER_TOMBSTONE':
      return 'WINNER_TOMBSTONE';
  }
}

const SAFE_RELAY_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;
const MAX_RELAY_ITEM_RETRIES = 5;

function toSafeRelayUid(raw: unknown, fallback = 'MT_ADMIN'): string {
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  if (SAFE_RELAY_ID_REGEX.test(trimmed)) return trimmed;
  const cleaned = trimmed.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  return cleaned.length > 0 ? cleaned : fallback;
}

function resolveTargetUidForOutgoingItem(
  item: SyncQueueItem,
  isAdminSender: boolean
): string {
  if (!isAdminSender) return 'MT_ADMIN';
  const p = (item.payload ?? {}) as Record<string, unknown>;
  if (typeof p.uid === 'string' && p.uid.trim()) {
    return toSafeRelayUid(p.uid, 'MT_ADMIN');
  }
  if (typeof p.threadUid === 'string' && p.threadUid.trim()) {
    return toSafeRelayUid(p.threadUid, 'MT_ADMIN');
  }
  if (typeof p.recipientUid === 'string' && p.recipientUid.trim()) {
    return toSafeRelayUid(p.recipientUid, 'MT_ADMIN');
  }
  return 'MT_ADMIN';
}

function extractEntityId(item: SyncQueueItem): string {
  const p = (item.payload ?? {}) as Record<string, unknown>;
  const candidates = [p.cardId, p.uid, p.id, p.winId, p.threadUid, item.id];
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.trim()) {
      return candidate.trim().slice(0, 120);
    }
  }
  return 'nitro_entity';
}

function isGuestPlaceholderQueueItem(item: SyncQueueItem): boolean {
  if (item.ownerUid === 'local-device-subscriber') return true;
  const p = (item.payload ?? {}) as Record<string, unknown>;
  return (
    !item.ownerUid &&
    (p.uid === 'local-device-subscriber' ||
      p.threadUid === 'local-device-subscriber')
  );
}

function isPermissionDeniedError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = String((err as { code?: unknown }).code ?? '').toLowerCase();
  const message = String(
    (err as { message?: unknown }).message ?? ''
  ).toLowerCase();
  return (
    code.includes('permission-denied') ||
    message.includes('permission-denied') ||
    message.includes('missing or insufficient permissions')
  );
}

function formatArabicSyncError(err: unknown): string {
  if (isPermissionDeniedError(err)) {
    return 'تعذر إرسال بعض بيانات المزامنة مؤقتاً — سيتم إعادة المحاولة تلقائياً.';
  }
  const message =
    err instanceof Error ? err.message.toLowerCase() : String(err ?? '').toLowerCase();
  if (
    message.includes('offline') ||
    message.includes('network') ||
    message.includes('unavailable') ||
    message.includes('failed to fetch')
  ) {
    return 'لا يوجد اتصال مستقر بالإنترنت — تم حفظ التغييرات محلياً وستتم مزامنتها تلقائياً.';
  }
  return 'تعذر إتمام المزامنة حالياً — سيتم إعادة المحاولة تلقائياً.';
}

/**
 * Strips raw hotspot passwords or sensitive auth tokens before writing into temporary Firestore relay,
 * ensuring valid JSON strictly within 32KB without mid-string truncation.
 */
function sanitizeRelayPayloadJson(item: SyncQueueItem): string {
  return compactRelayPayloadJson(item.payload, {
    keepFreeVoucher:
      item.kind === 'PRIZE_ASSIGNMENT' || item.kind === 'MY_PRIZE_DELIVERED',
  });
}

export async function syncRemoteResetEpoch(): Promise<number> {
  const localEpoch = await getActiveResetEpoch();
  try {
    const snap = await getDoc(doc(db, 'sync_meta', 'reset_epoch'));
    if (snap.exists()) {
      const remoteEpoch = Number(snap.data()?.epoch ?? 0);
      if (Number.isFinite(remoteEpoch) && remoteEpoch > localEpoch) {
        await setActiveResetEpoch(remoteEpoch);
        return remoteEpoch;
      }
    }
  } catch {
    // Offline or unauthenticated
  }
  return localEpoch;
}

export async function publishResetEpochToCloud(
  mtUid: string,
  newEpoch: number
): Promise<void> {
  await setDoc(doc(db, 'sync_meta', 'reset_epoch'), {
    epoch: Math.max(0, Math.floor(newEpoch)),
    updatedAt: serverTimestamp(),
    updatedByUid: mtUid,
  });
}

let activeRelayPushPromise: Promise<{
  sentCount: number;
  failedCount: number;
  lastError: string | null;
}> | null = null;

async function pushPendingOutboxToRelayInternal(params: {
  senderUid: string;
  isAdmin: boolean;
  onStatusChange?: (status: SyncRelayLifecycleStatus) => void;
}): Promise<{ sentCount: number; failedCount: number; lastError: string | null }> {
  const safeSenderUid = toSafeRelayUid(params.senderUid, '');
  if (!safeSenderUid) {
    return { sentCount: 0, failedCount: 0, lastError: null };
  }

  const allPending = await loadPendingSyncQueue();
  const pending: SyncQueueItem[] = [];
  for (const item of allPending) {
    if (isGuestPlaceholderQueueItem(item)) {
      await deleteSyncQueueItem(item.id).catch(() => undefined);
      continue;
    }
    if (!item.ownerUid || item.ownerUid === params.senderUid) {
      pending.push(item);
    }
  }
  if (pending.length === 0) {
    return { sentCount: 0, failedCount: 0, lastError: null };
  }

  const [rawDeviceId, activeEpoch, rawTtlHours] = await Promise.all([
    getOrCreateLocalDeviceId(),
    syncRemoteResetEpoch(),
    getRelayTtlHours(),
  ]);
  const deviceId =
    (rawDeviceId || 'nitro_device').trim().slice(0, 128) || 'nitro_device';
  const ttlHours = Math.max(24, Math.min(720, Math.floor(rawTtlHours || 24)));
  const safeResetEpoch = Math.max(0, Math.floor(activeEpoch || 0));

  let sentCount = 0;
  let failedCount = 0;
  let lastError: string | null = null;

  for (const item of pending) {
    params.onStatusChange?.('SENDING');
    const recipientUid = resolveTargetUidForOutgoingItem(item, params.isAdmin);
    const seq = Math.max(0, Math.floor(await getNextSyncSequence()));
    const rawSafeId = toSafeRelayEventId(item.id);
    const safeEventId =
      rawSafeId.length >= 4 ? rawSafeId : `ev_${rawSafeId.padEnd(4, '0')}`;
    const expiresAt = Timestamp.fromMillis(Date.now() + ttlHours * 3600_000);
    const payloadStr = sanitizeRelayPayloadJson(item);
    const relayDocRef = doc(db, 'sync_relay', safeEventId);

    try {
      await setDoc(relayDocRef, {
        eventId: safeEventId,
        senderUid: safeSenderUid,
        senderDeviceId: deviceId,
        recipientUid,
        recipientDeviceId: '',
        eventType: mapQueueKindToRelayEventType(item.kind),
        entityId: extractEntityId(item),
        schemaVersion: 1,
        sequenceNumber: seq,
        resetEpoch: safeResetEpoch,
        payload: payloadStr,
        createdAt: serverTimestamp(),
        expiresAt,
        deliveryStatus: 'SENT_TO_RELAY',
        acknowledgedAt: null,
        acknowledgedByUid: null,
      });
      await markSyncQueueItemSynced(item.id);
      sentCount += 1;
      params.onStatusChange?.('SENT_TO_FIRESTORE');
    } catch (err) {
      // If a previous attempt or concurrent trigger already wrote this exact eventId,
      // Firestore rejects the second setDoc as an invalid update. Verify existence and reconcile.
      if (isPermissionDeniedError(err)) {
        try {
          const existingSnap = await getDoc(relayDocRef);
          if (existingSnap.exists()) {
            const existingData = existingSnap.data();
            if (existingData?.senderUid === safeSenderUid) {
              await markSyncQueueItemSynced(item.id);
              sentCount += 1;
              params.onStatusChange?.('SENT_TO_FIRESTORE');
              continue;
            }
          }
        } catch {
          // Proceed to failure handling below
        }
        // Quarantine permanently rejected queue items after MAX_RELAY_ITEM_RETRIES
        // so one stale/corrupted local entry can never block sync indefinitely.
        if ((item.attempts ?? 0) + 1 >= MAX_RELAY_ITEM_RETRIES) {
          await deleteSyncQueueItem(item.id).catch(() => undefined);
          continue;
        }
      }

      const msg = formatArabicSyncError(err);
      await markSyncQueueItemFailed(item.id, msg);
      failedCount += 1;
      lastError = msg;
      params.onStatusChange?.('FAILED');
    }
  }

  return { sentCount, failedCount, lastError };
}

export async function pushPendingOutboxToRelay(params: {
  senderUid: string;
  isAdmin: boolean;
  onStatusChange?: (status: SyncRelayLifecycleStatus) => void;
}): Promise<{ sentCount: number; failedCount: number; lastError: string | null }> {
  if (activeRelayPushPromise) {
    return activeRelayPushPromise;
  }
  const run = pushPendingOutboxToRelayInternal(params).finally(() => {
    if (activeRelayPushPromise === run) {
      activeRelayPushPromise = null;
    }
  });
  activeRelayPushPromise = run;
  return run;
}

async function applyIncomingRelayEventLocally(
  envelope: SyncRelayEnvelope,
  currentUserUid: string,
  isAdmin: boolean
): Promise<boolean> {
  const parsed = JSON.parse(envelope.payload) as Record<string, unknown>;

  switch (envelope.eventType) {
    case 'CUSTOMER_UPSERT': {
      const cust = parsed as unknown as AdminCustomerRecord;
      if (!cust.uid) return false;
      if (isAdminAccountRecord(cust)) return true;
      await upsertLocalCustomer(
        {
          ...cust,
          syncStatus: 'SYNCED',
          lastSyncedAtMillis: Date.now(),
        },
        false // Never re-queue incoming sync event
      );
      if (Array.isArray(cust.dailyRecords)) {
        for (const pt of cust.dailyRecords) {
          if (pt?.voucherCode) {
            await upsertLocalCustomerVoucherUsage({
              uid: cust.uid,
              customerName: cust.fullName,
              voucherCode: pt.voucherCode,
              dateYmd: pt.date,
              bytesUsed: pt.bytesUsed,
              downloadBytes: pt.rxBytes,
              uploadBytes: pt.txBytes,
              secondsUsed: pt.secondsUsed,
              timestampMillis: cust.lastConnectedAtMillis ?? Date.now(),
            });
          }
        }
      }
      if (cust.activeVoucher && cust.activeVoucher !== '—') {
        await upsertLocalCustomerVoucherUsage({
          uid: cust.uid,
          customerName: cust.fullName,
          voucherCode: cust.activeVoucher,
          status: 'ACTIVE',
          remainBytes: cust.remainBytesTotal,
          timestampMillis: cust.lastConnectedAtMillis ?? Date.now(),
        });
      }
      return true;
    }
    case 'DAILY_USAGE_DELTA': {
      const pt = parsed as unknown as DailyUsagePoint & {
        uid?: string;
        customerName?: string;
        downloadBytes?: number;
        uploadBytes?: number;
        hasDataQuota?: boolean;
      };
      if (pt.date) {
        await saveLocalDailyUsagePoint(pt);
      }
      const actorUid = String(pt.uid || envelope.senderUid || '').trim();
      if (actorUid && pt.voucherCode) {
        await upsertLocalCustomerVoucherUsage({
          uid: actorUid,
          customerName: pt.customerName,
          voucherCode: pt.voucherCode,
          dateYmd: pt.date,
          bytesUsed: pt.bytesUsed,
          downloadBytes: pt.rxBytes ?? pt.downloadBytes,
          uploadBytes: pt.txBytes ?? pt.uploadBytes,
          secondsUsed: pt.secondsUsed,
          hasDataQuota: pt.hasDataQuota,
          timestampMillis: envelope.createdAtMillis,
        });
      }
      return true;
    }
    case 'VOUCHER_LOGIN_RECORDED': {
      const voucher = parsed.voucher as UsedVoucherRecord | undefined;
      const session = parsed.session as UsedVoucherSessionRecord | undefined;
      const actorUid = String(parsed.uid || envelope.senderUid || '').trim();
      const customerName =
        typeof parsed.customerName === 'string' ? parsed.customerName : undefined;
      if (voucher?.voucherCode) {
        const existing = await loadLocalUsedVouchers();
        const merged = [
          voucher,
          ...existing.filter((x) => x.voucherCode !== voucher.voucherCode),
        ];
        await saveLocalUsedVouchers(merged);
        if (actorUid) {
          await upsertLocalCustomerVoucherUsage({
            uid: actorUid,
            customerName,
            voucherCode: voucher.voucherCode,
            packageName: voucher.packageName,
            speedProfile: voucher.speedProfile,
            status: voucher.status,
            bytesUsed: voucher.totalBytesUsed,
            downloadBytes: voucher.downloadBytesUsed,
            uploadBytes: voucher.uploadBytesUsed,
            secondsUsed: session?.durationSeconds ?? 0,
            remainBytes: voucher.remainBytes,
            hasDataQuota: voucher.hasDataQuota,
            incrementSessions: 1,
            timestampMillis: voucher.lastUsedAtMillis || envelope.createdAtMillis,
          });
        }
      }
      if (session?.sessionId) {
        const existingSess = await loadLocalVoucherSessions();
        const mergedSess = [
          session,
          ...existingSess.filter((s) => s.sessionId !== session.sessionId),
        ];
        await saveLocalVoucherSessions(mergedSess);
      }
      return true;
    }
    case 'WHEEL_WIN': {
      const win = parsed as unknown as GameWinnerRecord;
      if (!win.id) return false;
      if (await isWinnerTombstoned(win.id)) {
        return true;
      }
      const existing = await loadLocalWinners();
      if (!existing.some((w) => w.id === win.id)) {
        await saveLocalWinner(win, false);
      }
      if (
        isAdmin &&
        (win.deliveryStatus === 'OUT_OF_STOCK' || win.deliveryStatus === 'PENDING_ASSIGNMENT') &&
        !win.prizeVoucherId
      ) {
        const alloc = await allocatePrizeForWheelWin({
          winnerUid: win.uid || envelope.senderUid,
          winnerName: win.userName || 'مشترك نيترو',
          winRecordId: win.id,
        });
        if (alloc.allocatedPrize && alloc.decryptedCode) {
          const saved = await saveLocalWinner(
            {
              ...win,
              deliveryStatus: 'ASSIGNED',
              prizeVoucherId: alloc.allocatedPrize.id,
              maskedPrizeCode: alloc.allocatedPrize.maskedCode,
              prizeProfile: alloc.allocatedPrize.prizeProfile,
              freeVoucher: '',
            },
            false
          );
          if (saved) {
            await enqueueSyncEvent('PRIZE_ASSIGNMENT', {
              id: `pa_${win.id}`,
              uid: win.uid || envelope.senderUid,
              winId: win.id,
              freeVoucher: alloc.decryptedCode,
              prizeProfile: alloc.allocatedPrize.prizeProfile,
              maskedPrizeCode: alloc.allocatedPrize.maskedCode,
            });
          }
        }
      }
      return true;
    }
    case 'PRIZE_ASSIGNMENT': {
      const winId = String(parsed.winId ?? '').trim();
      const resolvedWinId = winId || envelope.entityId.trim();
      if (resolvedWinId && (await isWinnerTombstoned(resolvedWinId))) {
        return true;
      }
      const freeVoucher = String(parsed.freeVoucher ?? '').trim();
      const prizeProfile = String(parsed.prizeProfile ?? 'هدية نيترو');
      const maskedPrizeCode = String(parsed.maskedPrizeCode ?? '••••');
      if (!freeVoucher) return false;
      const existingWinners = await loadLocalWinners();
      const existingWin = existingWinners.find((w) => w.id === resolvedWinId);
      if (existingWin) {
        await saveLocalWinner(
          {
            ...existingWin,
            freeVoucher,
            maskedPrizeCode,
            prizeProfile,
            deliveryStatus: 'DELIVERED',
          },
          false
        );
      } else {
        await saveLocalWinner(
          {
            id: resolvedWinId,
            uid: currentUserUid,
            userName: 'مشترك نيترو',
            userPhone: '',
            sourceVoucher: '',
            sourceProfile: prizeProfile,
            freeVoucher,
            prizeProfile,
            gameType: 'WHEEL',
            wonAtMillis: envelope.createdAtMillis,
            deliveryStatus: 'DELIVERED',
            maskedPrizeCode,
          },
          false
        );
      }
      return true;
    }
    case 'NITRO_CARD_WIN': {
      const cardId = String(parsed.cardId ?? '').trim();
      const roundId = String(parsed.roundId ?? '').trim();
      const winnerUid = String(parsed.uid ?? envelope.senderUid).trim();
      const userName = String(parsed.userName ?? 'مشترك نيترو').trim() || 'مشترك نيترو';
      const userPhone = String(parsed.userPhone ?? '').trim();
      const prizeProfile = String(parsed.prizeProfile ?? 'هدية نيترو').trim();
      if (!cardId || !roundId || !winnerUid) return false;
      if (!isAdmin) return true;

      // Try immediate atomic allocation from Admin's encrypted voucher vault
      const alloc = await allocatePrizeForWheelWin({
        winnerUid,
        winnerName: userName,
        winRecordId: cardId,
        preferredPrizeProfile: prizeProfile,
      });

      const now = Date.now();
      if (alloc.allocatedPrize && alloc.decryptedCode) {
        const delivery: UserMyPrizeRecord = {
          prizeDeliveryId: cardId,
          uid: winnerUid,
          cardId,
          roundId,
          prizeId: alloc.allocatedPrize.id,
          prizeProfile: alloc.allocatedPrize.prizeProfile,
          prizeCode: alloc.decryptedCode,
          maskedCode: alloc.allocatedPrize.maskedCode,
          sourceGame: 'NITRO_CARDS',
          status: 'DELIVERED',
          awardedAtMillis: Number(parsed.createdAtMillis ?? now),
          deliveredAtMillis: now,
          acknowledgedAtMillis: null,
          fulfilledFromBackorder: false,
        };
        await saveLocalUserMyPrize(delivery);
        void adminPublishFulfilledPrizeToCloud(delivery);
        await enqueueSyncEvent('MY_PRIZE_DELIVERED', {
          ...delivery,
          freeVoucher: delivery.prizeCode,
        });
        await saveLocalSupportMessage({
          threadUid: winnerUid,
          userName,
          userPhone,
          message: {
            id: `msg_prize_${cardId}`,
            senderId: 'mt-admin',
            isAdmin: true,
            text: buildRestockCustomerNotificationAr({
              prizeProfile: delivery.prizeProfile,
              maskedCode: delivery.maskedCode,
            }),
            timestampMillis: now,
            deliveryStatus: 'PENDING_SEND',
            syncState: 'LOCAL',
          },
          incrementUnreadForAdmin: false,
          queueForSync: true,
        });
        await saveLocalWinner(
          {
            id: cardId,
            uid: winnerUid,
            userName,
            userPhone,
            sourceVoucher: '',
            sourceProfile: 'بطائق نيترو',
            freeVoucher: '',
            prizeProfile: delivery.prizeProfile,
            gameType: 'NITRO_CARDS',
            wonAtMillis: delivery.awardedAtMillis,
            deliveryStatus: 'ASSIGNED',
            prizeVoucherId: delivery.prizeId,
            maskedPrizeCode: delivery.maskedCode,
          },
          false
        );
      } else {
        // Out of stock: queue PENDING_STOCK backorder + trigger Admin stock-out alert (NEVER fake a code!)
        const existingBackorders = await loadLocalPrizeBackorders();
        const backorder: NitroPrizeBackorderRecord = {
          backorderId: cardId,
          cardId,
          roundId,
          uid: winnerUid,
          userName,
          userPhone,
          prizeProfile,
          status: 'PENDING_STOCK',
          createdAtMillis: Number(parsed.createdAtMillis ?? now),
          fulfilledAtMillis: null,
          fulfilledPrizeId: null,
          fulfilledMaskedCode: null,
          customerNotifiedAtMillis: null,
        };
        await saveLocalPrizeBackorder(backorder);
        const pendingCount =
          existingBackorders.filter(
            (b) => b.status === 'PENDING_STOCK' && b.backorderId !== cardId
          ).length + 1;
        const alert: AdminStockAlertRecord = {
          alertId: `stockout_${cardId}`,
          type: 'PRIZE_STOCK_DEPLETED',
          severity: pendingCount >= 3 ? 'CRITICAL' : 'HIGH',
          triggeredByUid: winnerUid,
          triggeredByCardId: cardId,
          triggeredByRoundId: roundId,
          pendingBackordersCount: pendingCount,
          messageAr: buildAdminStockOutAlertMessageAr({
            userName,
            prizeProfile,
            pendingCount,
          }),
          createdAtMillis: now,
          resolvedAtMillis: null,
          resolved: false,
        };
        await saveLocalAdminStockAlert(alert);
      }
      return true;
    }
    case 'PRIZE_STOCK_OUT_ALERT': {
      if (!isAdmin) return true;
      const alert = parsed as unknown as AdminStockAlertRecord;
      if (alert?.alertId) {
        await saveLocalAdminStockAlert(alert);
      }
      return true;
    }
    case 'MY_PRIZE_DELIVERED': {
      const cardId = String(parsed.cardId ?? parsed.prizeDeliveryId ?? '').trim();
      const prizeCode = String(parsed.prizeCode ?? parsed.freeVoucher ?? '').trim();
      if (!cardId || !prizeCode) return false;
      const delivery: UserMyPrizeRecord = {
        prizeDeliveryId: cardId,
        uid: String(parsed.uid ?? currentUserUid),
        cardId,
        roundId: String(parsed.roundId ?? ''),
        prizeId: String(parsed.prizeId ?? ''),
        prizeProfile: String(parsed.prizeProfile ?? 'هدية نيترو'),
        prizeCode,
        maskedCode: String(parsed.maskedCode ?? '••••'),
        sourceGame: parsed.sourceGame === 'WHEEL' ? 'WHEEL' : 'NITRO_CARDS',
        status: 'DELIVERED',
        awardedAtMillis: Number(parsed.awardedAtMillis ?? envelope.createdAtMillis),
        deliveredAtMillis: Number(parsed.deliveredAtMillis ?? Date.now()),
        acknowledgedAtMillis: null,
        fulfilledFromBackorder: Boolean(parsed.fulfilledFromBackorder),
      };
      await saveLocalUserMyPrize(delivery);

      const records = await loadLocalNitroCardRecords(currentUserUid);
      const existingRec = records.find((r) => r.cardId === cardId);
      if (existingRec) {
        const updatedRec: NitroScratchCardRecord = {
          ...existingRec,
          outcome: 'WIN',
          prizeId: delivery.prizeId,
          prizeProfile: delivery.prizeProfile,
          prizeCode: delivery.prizeCode,
          maskedPrizeCode: delivery.maskedCode,
          statusMessageAr: NITRO_CARDS_WIN_MESSAGE_AR,
        };
        await saveLocalNitroCardRecord(updatedRec);
      }
      return true;
    }
    case 'WINNER_TOMBSTONE': {
      const winId = String(parsed.winId ?? envelope.entityId ?? '').trim();
      if (!winId) return false;
      const deletedAtMillis = Number(
        parsed.deletedAtMillis ?? envelope.createdAtMillis ?? Date.now()
      );
      const deletedByUid = String(
        parsed.deletedByUid ?? envelope.senderUid ?? 'mt-admin'
      );
      await applyIncomingWinnerTombstones([
        {
          winId,
          deletedAtMillis: Number.isFinite(deletedAtMillis)
            ? deletedAtMillis
            : Date.now(),
          deletedByUid,
          cloudDeleteStatus: 'DONE',
          attempts: 1,
          lastAttemptMillis: Date.now(),
          lastError: null,
        },
      ]);
      return true;
    }
    case 'SUPPORT_MESSAGE': {
      const threadUid = String(parsed.threadUid ?? envelope.senderUid);
      const userName = String(parsed.userName ?? 'مشترك نيترو');
      const userPhone = String(parsed.userPhone ?? '');
      const message = parsed.message as ChatMessage | undefined;
      if (!message?.id || !message?.text) return false;
      const localReadMs = getLocalAdminThreadLastReadMillis(threadUid);
      const msgTs = Math.max(0, Number(message.timestampMillis) || 0);
      const alreadyReadByAdmin =
        !message.isAdmin && localReadMs > 0 && msgTs > 0 && msgTs <= localReadMs;
      await saveLocalSupportMessage({
        threadUid,
        userName,
        userPhone,
        message: {
          ...message,
          deliveryStatus: alreadyReadByAdmin ? 'READ' : 'DELIVERED',
          syncState: 'SYNCED',
        },
        incrementUnreadForAdmin:
          !message.isAdmin && currentUserUid !== threadUid && !alreadyReadByAdmin,
        queueForSync: false,
      });
      return true;
    }
    case 'SUPPORT_READ_RECEIPT': {
      const threadUid = String(
        parsed.threadUid ?? parsed.uid ?? envelope.entityId ?? ''
      ).trim();
      if (!threadUid) return false;
      const nextStatus =
        parsed.status === 'RESOLVED' || parsed.status === 'OPEN'
          ? parsed.status
          : undefined;
      await updateLocalThreadReadStatus(threadUid, nextStatus);
      return true;
    }
    case 'TOMBSTONE': {
      const tomb = parsed as unknown as TombstoneEvent;
      if (tomb.uid && tomb.action) {
        await applyCustomerTombstone({
          uid: tomb.uid,
          action: tomb.action,
          actorUid: tomb.actorUid || envelope.senderUid,
          queueForSync: false,
        });
      }
      return true;
    }
    case 'ATTEMPTS_ADJUSTED': {
      const uid = String(parsed.uid ?? currentUserUid);
      const nextAttempts = Number(parsed.remainingAttempts ?? 0);
      const customers = await loadLocalCustomers();
      const target = customers.find((c) => c.uid === uid);
      if (target) {
        await upsertLocalCustomer(
          {
            ...target,
            remainingAttempts: Math.max(0, Math.min(1_000_000, Math.floor(nextAttempts))),
            syncStatus: 'SYNCED',
            lastSyncedAtMillis: Date.now(),
          },
          false
        );
      }
      return true;
    }
    default:
      return true;
  }
}

function docToRelayEnvelope(id: string, data: Record<string, unknown>): SyncRelayEnvelope {
  const createdMs =
    (data.createdAt as { toMillis?: () => number } | undefined)?.toMillis?.() ?? Date.now();
  const expiresMs =
    (data.expiresAt as { toMillis?: () => number } | undefined)?.toMillis?.() ??
    createdMs + 24 * 3600_000;
  const ackMs =
    (data.acknowledgedAt as { toMillis?: () => number } | undefined)?.toMillis?.() ?? null;
  return {
    eventId: String(data.eventId ?? id),
    senderUid: String(data.senderUid ?? ''),
    senderDeviceId: String(data.senderDeviceId ?? ''),
    recipientUid: String(data.recipientUid ?? ''),
    recipientDeviceId: String(data.recipientDeviceId ?? ''),
    eventType: (data.eventType as SyncRelayEventType) ?? 'CUSTOMER_UPSERT',
    entityId: String(data.entityId ?? id),
    schemaVersion: Number(data.schemaVersion ?? 1),
    sequenceNumber: Number(data.sequenceNumber ?? 0),
    resetEpoch: Number(data.resetEpoch ?? 0),
    payload: String(data.payload ?? '{}'),
    createdAtMillis: createdMs,
    expiresAtMillis: expiresMs,
    deliveryStatus:
      data.deliveryStatus === 'ACK_SAVED'
        ? 'ACK_SAVED'
        : data.deliveryStatus === 'RECEIVED_BY_TARGET'
        ? 'RECEIVED_BY_TARGET'
        : 'SENT_TO_RELAY',
    acknowledgedAtMillis: ackMs,
    acknowledgedByUid:
      typeof data.acknowledgedByUid === 'string' ? data.acknowledgedByUid : null,
  };
}

interface PullRelayParams {
  receiverUid: string;
  isAdmin: boolean;
  activeVoucherCode?: string;
  onStatusChange?: (status: SyncRelayLifecycleStatus) => void;
  onHydrate?: () => Promise<void>;
}

let pullInFlightPromise: Promise<{ receivedCount: number; failedCount: number }> | null = null;
let rerunPullRequested = false;
let latestPullParams: PullRelayParams | null = null;

/**
 * Pulls and applies pending relay events addressed to this device, writes ACK_SAVED,
 * and deletes confirmed relay documents from Cloud Firestore immediately.
 * Serialized with an in-flight lock so concurrent snapshot events cannot double-process or double-allocate prizes.
 */
export async function pullAndAckIncomingRelayEvents(
  params: PullRelayParams
): Promise<{ receivedCount: number; failedCount: number }> {
  latestPullParams = params;
  if (pullInFlightPromise) {
    rerunPullRequested = true;
    return pullInFlightPromise;
  }

  pullInFlightPromise = (async () => {
    let totalReceived = 0;
    let totalFailed = 0;
    do {
      rerunPullRequested = false;
      const activeParams = latestPullParams ?? params;
      const res = await runPullAndAckPass(activeParams);
      totalReceived += res.receivedCount;
      totalFailed += res.failedCount;
    } while (rerunPullRequested);
    return { receivedCount: totalReceived, failedCount: totalFailed };
  })();

  try {
    return await pullInFlightPromise;
  } finally {
    pullInFlightPromise = null;
  }
}

async function runPullAndAckPass(params: {
  receiverUid: string;
  isAdmin: boolean;
  activeVoucherCode?: string;
  onStatusChange?: (status: SyncRelayLifecycleStatus) => void;
  onHydrate?: () => Promise<void>;
}): Promise<{ receivedCount: number; failedCount: number }> {
  const recipientKey = params.isAdmin ? 'MT_ADMIN' : params.receiverUid;
  const [activeEpoch, processedSet, localDeviceId] = await Promise.all([
    syncRemoteResetEpoch(),
    loadProcessedEventIds(),
    getOrCreateLocalDeviceId(),
  ]);

  let receivedCount = 0;
  let failedCount = 0;

  const snap = await getDocs(
    query(collection(db, 'sync_relay'), where('recipientUid', '==', recipientKey))
  );

  // Never confirm remote sync using offline local Firestore cache
  if (snap.metadata.fromCache && snap.docs.length === 0) {
    return { receivedCount: 0, failedCount: 0 };
  }

  for (const d of snap.docs) {
    const env = docToRelayEnvelope(d.id, d.data());
    if (env.senderUid === params.receiverUid && env.senderDeviceId === localDeviceId) {
      continue;
    }

    params.onStatusChange?.('RECEIVED_BY_TARGET');
    const decision = shouldAcceptIncomingRelayEvent({
      event: env,
      activeResetEpoch: activeEpoch,
      processedEventIds: processedSet,
    });

    if (!decision.accept) {
      // Delete duplicate/stale-epoch/expired doc to keep Firestore clean
      if (decision.reason === 'expired' || decision.reason === 'stale_epoch' || decision.reason === 'duplicate') {
        try {
          await deleteDoc(doc(db, 'sync_relay', env.eventId));
        } catch {
          // Ignore delete failure if not permitted
        }
      }
      continue;
    }

    try {
      await applyIncomingRelayEventLocally(env, params.receiverUid, params.isAdmin);
      await recordProcessedEvent(env.eventId);
      processedSet.add(env.eventId);
      params.onStatusChange?.('SAVED_LOCALLY_AT_TARGET');

      // Send explicit ACK then delete relay doc immediately
      try {
        await updateDoc(doc(db, 'sync_relay', env.eventId), {
          deliveryStatus: 'ACK_SAVED',
          acknowledgedAt: serverTimestamp(),
          acknowledgedByUid: params.receiverUid,
        });
      } catch {
        // Proceed straight to delete if receiver owns delete permission
      }
      await deleteDoc(doc(db, 'sync_relay', env.eventId));
      receivedCount += 1;
      params.onStatusChange?.('SYNCED');
    } catch (err) {
      if (err instanceof SyntaxError) {
        // Poison-pill corrupt JSON payload: quarantine and delete so future syncs never wedge
        await recordProcessedEvent(env.eventId).catch(() => undefined);
        processedSet.add(env.eventId);
        await deleteDoc(doc(db, 'sync_relay', env.eventId)).catch(() => undefined);
        continue;
      }
      failedCount += 1;
      params.onStatusChange?.('FAILED');
    }
  }

  await checkAndEnforce900MbCap(params.activeVoucherCode);
  if (receivedCount > 0 && params.onHydrate) {
    await params.onHydrate();
  }
  return { receivedCount, failedCount };
}

/**
 * Subscribes to live sync_relay events targeting this user (or 'MT_ADMIN' for MT operator),
 * plus cleanup of ACKed outgoing docs.
 */
export function subscribeHybridRelayListener(params: {
  uid: string;
  isAdmin: boolean;
  activeVoucherCode?: string;
  onStatusChange?: (status: SyncRelayLifecycleStatus) => void;
  onHydrate?: () => Promise<void>;
  onError?: (msg: string) => void;
}): Unsubscribe {
  const recipientKey = params.isAdmin ? 'MT_ADMIN' : params.uid;
  const qIncoming = query(
    collection(db, 'sync_relay'),
    where('recipientUid', '==', recipientKey)
  );
  const qOutgoingAck = query(
    collection(db, 'sync_relay'),
    where('senderUid', '==', params.uid),
    where('deliveryStatus', '==', 'ACK_SAVED')
  );

  const unsubIn = onSnapshot(
    qIncoming,
    (snap) => {
      if (snap.docs.length > 0) {
        void pullAndAckIncomingRelayEvents({
          receiverUid: params.uid,
          isAdmin: params.isAdmin,
          activeVoucherCode: params.activeVoucherCode,
          onStatusChange: params.onStatusChange,
          onHydrate: params.onHydrate,
        });
      }
    },
    (err) => {
      params.onError?.(err.message);
    }
  );

  let disposed = false;
  const inFlightAckDeletes = new Set<string>();
  const pendingDeleteTimers = new Set<ReturnType<typeof setTimeout>>();

  const unsubAck = onSnapshot(
    qOutgoingAck,
    (snap) => {
      if (disposed || snap.metadata.fromCache) return;
      for (const d of snap.docs) {
        const docId = d.id;
        if (inFlightAckDeletes.has(docId)) continue;
        inFlightAckDeletes.add(docId);
        const timer = setTimeout(() => {
          pendingDeleteTimers.delete(timer);
          if (disposed) {
            inFlightAckDeletes.delete(docId);
            return;
          }
          void deleteDoc(doc(db, 'sync_relay', docId))
            .catch(() => undefined)
            .finally(() => {
              inFlightAckDeletes.delete(docId);
            });
          void deleteSyncQueueItemsBySafeEventId(docId).catch(() => undefined);
        }, 150);
        pendingDeleteTimers.add(timer);
      }
    },
    () => undefined
  );

  return () => {
    disposed = true;
    for (const timer of pendingDeleteTimers) {
      clearTimeout(timer);
    }
    pendingDeleteTimers.clear();
    unsubIn();
    unsubAck();
  };
}

export const MAX_SUPPORT_CLOUD_MEDIA_CHARS = 350_000;

export interface MirrorSupportChatResult {
  ok: boolean;
  reason: 'OK' | 'OFFLINE' | 'MEDIA_TOO_LARGE' | 'INVALID_MEDIA' | 'INVALID_INPUT' | 'FAILED';
  messageAr?: string;
}

/**
 * Mirrors a support chat message (including image/audio media attachments) directly
 * to Firestore `/chats/{threadUid}` and `/chats/{threadUid}/messages/{messageId}`
 * with explicit size validation so attachments are never silently stripped.
 */
export async function mirrorSupportMessageToCloudChatDetailed(params: {
  threadUid: string;
  userName: string;
  userPhone: string;
  message: ChatMessage;
  isAdminSender: boolean;
}): Promise<MirrorSupportChatResult> {
  const cleanThreadUid = (params.threadUid || '').trim();
  const cleanText = (params.message.text || '').trim().slice(0, 2000);
  const cleanMsgId = (params.message.id || '').trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  if (!cleanThreadUid || !cleanText || !cleanMsgId) {
    return {
      ok: false,
      reason: 'INVALID_INPUT',
      messageAr: 'بيانات رسالة الدعم غير مكتملة.',
    };
  }

  const hasMedia =
    params.message.mediaType === 'IMAGE' ||
    params.message.mediaType === 'AUDIO' ||
    Boolean(params.message.mediaDataUrl);

  if (hasMedia) {
    const dataUrl = (params.message.mediaDataUrl || '').trim();
    if (
      (params.message.mediaType !== 'IMAGE' && params.message.mediaType !== 'AUDIO') ||
      dataUrl.length < 20
    ) {
      return {
        ok: false,
        reason: 'INVALID_MEDIA',
        messageAr: 'صيغة المرفق غير صالحة للرفع إلى السحابة.',
      };
    }
    if (dataUrl.length > MAX_SUPPORT_CLOUD_MEDIA_CHARS) {
      return {
        ok: false,
        reason: 'MEDIA_TOO_LARGE',
        messageAr:
          'حجم المرفق يتجاوز الحد المسموح به في السحابة (350 كيلوبايت). يرجى اختيار صورة أصغر أو تسجيل صوتي أقصر.',
      };
    }
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      ok: false,
      reason: 'OFFLINE',
      messageAr: 'أنت غير متصل حالياً — تم حفظ الرسالة محلياً وسيتم رفعها تلقائياً عند توفر الاتصال.',
    };
  }

  const safeUserName = (params.userName || 'مشترك نيترو').trim().slice(0, 120) || 'مشترك نيترو';
  const safeUserPhone = (params.userPhone || '').trim().slice(0, 20);
  const threadRef = doc(db, 'chats', cleanThreadUid);
  const msgRef = doc(db, 'chats', cleanThreadUid, 'messages', cleanMsgId);

  try {
    const existingThread = await getDoc(threadRef);
    if (existingThread.exists()) {
      if (params.isAdminSender) {
        await updateDoc(threadRef, {
          user_name: safeUserName,
          user_phone: safeUserPhone,
          last_message: cleanText,
          updated_at: serverTimestamp(),
          unread_by_admin: 0,
        });
      } else {
        await updateDoc(threadRef, {
          user_name: safeUserName,
          user_phone: safeUserPhone,
          last_message: cleanText,
          updated_at: serverTimestamp(),
          unread_by_admin: increment(1),
        });
      }
    } else {
      await setDoc(threadRef, {
        uid: cleanThreadUid,
        user_name: safeUserName,
        user_phone: safeUserPhone,
        last_message: cleanText,
        updated_at: serverTimestamp(),
        unread_by_admin: params.isAdminSender ? 0 : 1,
      });
    }

    const msgPayload: Record<string, unknown> = {
      sender_id: params.isAdminSender
        ? (params.message.senderId || 'mt_admin').slice(0, 128)
        : cleanThreadUid,
      is_admin: Boolean(params.isAdminSender),
      text: cleanText,
      timestamp: serverTimestamp(),
    };
    if (
      (params.message.mediaType === 'IMAGE' ||
        params.message.mediaType === 'AUDIO') &&
      params.message.mediaDataUrl
    ) {
      msgPayload.media_type = params.message.mediaType;
      msgPayload.media_data_url = params.message.mediaDataUrl;
      if (params.message.mediaMimeType) {
        msgPayload.media_mime_type = params.message.mediaMimeType.slice(0, 80);
      }
      if (
        typeof params.message.mediaDurationSeconds === 'number' &&
        Number.isFinite(params.message.mediaDurationSeconds)
      ) {
        msgPayload.media_duration_seconds = Math.min(
          180,
          Math.max(0, Math.round(params.message.mediaDurationSeconds))
        );
      }
      if (params.message.mediaFileName) {
        msgPayload.media_file_name = params.message.mediaFileName.slice(0, 120);
      }
    }
    await setDoc(msgRef, msgPayload);
    return { ok: true, reason: 'OK' };
  } catch (err) {
    console.warn('[SUPPORT_CHAT] Failed to mirror support message to cloud:', err);
    return {
      ok: false,
      reason: 'FAILED',
      messageAr: 'تعذر رفع الرسالة إلى السحابة حالياً — تم حفظها محلياً لإعادة المحاولة تلقائياً.',
    };
  }
}

/**
 * Backward-compatible boolean wrapper around `mirrorSupportMessageToCloudChatDetailed`.
 */
export async function mirrorSupportMessageToCloudChat(params: {
  threadUid: string;
  userName: string;
  userPhone: string;
  message: ChatMessage;
  isAdminSender: boolean;
}): Promise<boolean> {
  const result = await mirrorSupportMessageToCloudChatDetailed(params);
  return result.ok;
}

/**
 * Flushes any locally queued support chat messages (including IMAGE and AUDIO media
 * that cannot pass through the 32KB `sync_relay` envelope) directly to Cloud Firestore
 * once the device reconnects.
 */
export async function flushPendingSupportChatMessagesToCloud(params: {
  actorUid: string;
  isAdmin: boolean;
}): Promise<{ flushedCount: number; failedCount: number }> {
  const actorUid = (params.actorUid || '').trim();
  if (!actorUid) return { flushedCount: 0, failedCount: 0 };
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { flushedCount: 0, failedCount: 0 };
  }
  if (!auth.currentUser) {
    return { flushedCount: 0, failedCount: 0 };
  }

  let flushedCount = 0;
  let failedCount = 0;

  try {
    const threads = await loadLocalSupportThreads();
    for (const thread of threads) {
      if (!params.isAdmin && thread.uid !== actorUid) {
        continue;
      }
      const pendingMessages = thread.messages.filter((msg) => {
        const isPending =
          msg.deliveryStatus === 'PENDING_SEND' || msg.syncState === 'LOCAL';
        if (!isPending) return false;
        return params.isAdmin ? msg.isAdmin === true : msg.isAdmin !== true;
      });

      for (const pendingMsg of pendingMessages) {
        const result = await mirrorSupportMessageToCloudChatDetailed({
          threadUid: thread.uid,
          userName: thread.userName || 'مشترك نيترو',
          userPhone: thread.userPhone || '',
          message: pendingMsg,
          isAdminSender: Boolean(pendingMsg.isAdmin),
        });
        if (result.ok) {
          await saveLocalSupportMessage({
            threadUid: thread.uid,
            userName: thread.userName || 'مشترك نيترو',
            userPhone: thread.userPhone || '',
            message: {
              ...pendingMsg,
              deliveryStatus: 'DELIVERED',
              syncState: 'SYNCED',
            },
            incrementUnreadForAdmin: false,
            queueForSync: false,
          });
          flushedCount += 1;
        } else if (result.reason !== 'MEDIA_TOO_LARGE' && result.reason !== 'INVALID_MEDIA') {
          failedCount += 1;
        }
      }
    }
  } catch (err) {
    console.warn('[SUPPORT_CHAT] Failed flushing pending support chat messages:', err);
  }

  return { flushedCount, failedCount };
}

/**
 * Sets or clears the Admin-only `is_hidden` flag on `/chats/{threadUid}` in Firestore.
 * Creates the thread document if it doesn't exist yet (e.g., new hidden conversation).
 */
export async function setCloudSupportThreadHidden(params: {
  threadUid: string;
  isHidden: boolean;
  userName?: string;
  userPhone?: string;
}): Promise<boolean> {
  const cleanThreadUid = (params.threadUid || '').trim();
  if (!cleanThreadUid) return false;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
  if (!auth.currentUser) return false;

  const threadRef = doc(db, 'chats', cleanThreadUid);
  const safeUserName =
    (params.userName || 'مشترك نيترو').trim().slice(0, 120) || 'مشترك نيترو';
  const safeUserPhone = (params.userPhone || '').trim().slice(0, 20);
  try {
    const existing = await getDoc(threadRef);
    if (existing.exists()) {
      await updateDoc(threadRef, {
        is_hidden: Boolean(params.isHidden),
        updated_at: serverTimestamp(),
      });
    } else {
      await setDoc(threadRef, {
        uid: cleanThreadUid,
        user_name: safeUserName,
        user_phone: safeUserPhone,
        last_message: '',
        updated_at: serverTimestamp(),
        unread_by_admin: 0,
        is_hidden: Boolean(params.isHidden),
      });
    }
    return true;
  } catch {
    return false;
  }
}

const ADMIN_THREAD_READ_MAP_STORAGE_KEY = 'nitro_admin_thread_last_read_ms';

function readLocalAdminThreadLastReadMap(): Record<string, number> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(ADMIN_THREAD_READ_MAP_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, number> = {};
    for (const [key, val] of Object.entries(parsed as Record<string, unknown>)) {
      const num = Number(val);
      if (key && Number.isFinite(num) && num > 0) {
        out[key] = Math.floor(num);
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function getLocalAdminThreadLastReadMillis(threadUid: string): number {
  const clean = (threadUid || '').trim();
  if (!clean) return 0;
  return readLocalAdminThreadLastReadMap()[clean] ?? 0;
}

export function recordLocalAdminThreadReadMillis(
  threadUid: string,
  readAtMillis: number = Date.now()
): void {
  const clean = (threadUid || '').trim();
  if (!clean || typeof window === 'undefined') return;
  try {
    const map = readLocalAdminThreadLastReadMap();
    const nextMs = Math.max(map[clean] ?? 0, Math.floor(readAtMillis || Date.now()));
    map[clean] = nextMs;
    const entries = Object.entries(map)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 300);
    window.localStorage.setItem(
      ADMIN_THREAD_READ_MAP_STORAGE_KEY,
      JSON.stringify(Object.fromEntries(entries))
    );
  } catch {
    // Ignore storage quota restrictions
  }
}

/**
 * Resets `unread_by_admin` to `0` on `/chats/{threadUid}` in Firestore when MT Admin reads a thread.
 * Records a local read watermark immediately and writes a schema-compliant document so legacy
 * docs missing fields can never fail `isValidChatThread` validation silently.
 */
export async function markCloudSupportThreadReadByAdmin(
  threadUid: string
): Promise<boolean> {
  const cleanThreadUid = (threadUid || '').trim();
  if (!cleanThreadUid) return false;
  recordLocalAdminThreadReadMillis(cleanThreadUid, Date.now());
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
  if (!auth.currentUser) return false;

  const threadRef = doc(db, 'chats', cleanThreadUid);
  try {
    const existing = await getDoc(threadRef);
    if (!existing.exists()) return false;
    const data = existing.data() as Record<string, unknown>;
    const currentUnread = Number(data?.unread_by_admin ?? 0);
    if (!Number.isFinite(currentUnread) || currentUnread <= 0) {
      return true;
    }
    const safeUserName =
      typeof data.user_name === 'string' && data.user_name.trim().length > 0
        ? data.user_name.trim().slice(0, 120)
        : 'مشترك نيترو';
    const safeUserPhone =
      typeof data.user_phone === 'string' ? data.user_phone.trim().slice(0, 20) : '';
    const safeLastMessage =
      typeof data.last_message === 'string'
        ? data.last_message.slice(0, 2000)
        : '';
    const sanitizedPayload: Record<string, unknown> = {
      uid: cleanThreadUid,
      user_name: safeUserName,
      user_phone: safeUserPhone,
      last_message: safeLastMessage,
      updated_at: serverTimestamp(),
      unread_by_admin: 0,
    };
    if (typeof data.is_hidden === 'boolean') {
      sanitizedPayload.is_hidden = data.is_hidden;
    }
    await setDoc(threadRef, sanitizedPayload);
    return true;
  } catch (err) {
    console.warn('[SUPPORT_CHAT] Failed to reset unread_by_admin in cloud:', err);
    return false;
  }
}

let lastCloudUsersSyncAtMillis = 0;
const CLOUD_USERS_SYNC_THROTTLE_MS = 20_000;

async function applyCloudUserDocsToLocalAdminStore(
  docs: Array<{ id: string; data: () => Record<string, unknown> }>,
  seenSignatures?: Map<string, string>
): Promise<number> {
  const existingLocalList = await loadLocalCustomers();
  const existingByUid = new Map<string, AdminCustomerRecord>();
  for (const c of existingLocalList) {
    existingByUid.set(c.uid, c);
  }

  let appliedCount = 0;
  const nowMillis = Date.now();

  for (const d of docs) {
    const data = d.data() as Record<string, unknown>;
    const uid = String(data.uid ?? d.id).trim();
    if (!uid) continue;

    const updatedMs =
      (data.updated_at as { toMillis?: () => number } | undefined)?.toMillis?.() ?? 0;
    const createdMs =
      (data.created_at as { toMillis?: () => number } | undefined)?.toMillis?.() ?? 0;
    const sig = `${String(data.full_name ?? '')}|${String(data.email ?? '')}|${String(data.phone ?? '')}|${String(data.role ?? '')}|${Boolean(data.is_deleted)}|${String(data.remaining_game_attempts ?? '')}|${updatedMs}`;

    const existingLocal = existingByUid.get(uid) ?? null;
    if (seenSignatures && existingLocal && seenSignatures.get(uid) === sig) {
      continue;
    }

    const merged = mergeCloudUserDocIntoAdminCustomer({
      cloudDoc: {
        docId: d.id,
        uid: data.uid,
        full_name: data.full_name,
        email: data.email,
        phone: data.phone,
        role: data.role,
        is_deleted: data.is_deleted,
        remaining_game_attempts: data.remaining_game_attempts,
        createdAtMillis: createdMs > 0 ? createdMs : null,
      },
      existingLocal,
      nowMillis,
    });

    seenSignatures?.set(uid, sig);
    if (!merged) continue;

    await upsertLocalCustomer(merged, false);
    if (
      existingLocal &&
      (existingLocal.fullName !== merged.fullName ||
        existingLocal.phone !== merged.phone)
    ) {
      await propagateCustomerNameLocally({
        uid: merged.uid,
        fullName: merged.fullName,
        phone: merged.phone,
      }).catch(() => undefined);
    }
    existingByUid.set(uid, merged);
    appliedCount += 1;
  }

  return appliedCount;
}

/**
 * Pulls registered customer profiles directly from Cloud Firestore `/users` (bounded with `limit`)
 * and merges them into the Admin's local IndexedDB customer directory without overwriting local telemetry.
 */
export async function syncCloudUsersToLocalAdminCustomers(options?: {
  force?: boolean;
  limitCount?: number;
}): Promise<number> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return 0;
  if (!auth.currentUser) return 0;

  const now = Date.now();
  if (
    !options?.force &&
    now - lastCloudUsersSyncAtMillis < CLOUD_USERS_SYNC_THROTTLE_MS
  ) {
    return 0;
  }

  try {
    const snap = await getDocs(
      query(collection(db, 'users'), limit(options?.limitCount ?? 500))
    );
    if (snap.metadata.fromCache && snap.empty) {
      return 0;
    }
    lastCloudUsersSyncAtMillis = Date.now();
    return await applyCloudUserDocsToLocalAdminStore(snap.docs);
  } catch {
    return 0;
  }
}

/**
 * Real-time listener on Cloud Firestore `/users` (Admin only, bounded with `limit(500)`)
 * so registered customers always appear immediately in Admin's Customers section across devices.
 */
export function subscribeCloudRegisteredCustomersForAdmin(params: {
  isAdmin: boolean;
  onHydrate?: () => Promise<void>;
}): Unsubscribe {
  if (!params.isAdmin) return () => undefined;
  let disposed = false;
  const seenSignatures = new Map<string, string>();

  const unsub = onSnapshot(
    query(collection(db, 'users'), limit(500)),
    (snap) => {
      if (disposed || (snap.metadata.fromCache && snap.empty)) return;
      void (async () => {
        try {
          const applied = await applyCloudUserDocsToLocalAdminStore(
            snap.docs,
            seenSignatures
          );
          if (applied > 0 && !disposed) {
            await params.onHydrate?.();
          }
        } catch {
          // Non-fatal: manual sync fallback remains available
        }
      })();
    },
    () => undefined
  );

  return () => {
    disposed = true;
    unsub();
  };
}

/**
 * Real-time listener on Firestore /chats for instant Customer <-> Admin support messaging.
 * Admin listens to all chat threads and pulls new messages immediately; customers listen
 * directly to their own /chats/{uid}/messages stream.
 */
export function subscribeRealtimeSupportChats(params: {
  uid: string;
  isAdmin: boolean;
  onHydrate?: () => Promise<void>;
}): Unsubscribe {
  const cleanUid = (params.uid || '').trim();
  if (!cleanUid) return () => undefined;

  if (params.isAdmin) {
    let disposed = false;
    const lastSeenThreadKey = new Map<string, string>();

    const unsubAdminChats = onSnapshot(
      collection(db, 'chats'),
      (snap) => {
        if (disposed || snap.empty) return;
        void (async () => {
          try {
            const localThreads = await loadLocalSupportThreads();
            const localThreadByUid = new Map(
              localThreads.map((t) => [t.uid, t])
            );
            const knownMsgIds = new Set<string>();
            for (const t of localThreads) {
              for (const m of t.messages) knownMsgIds.add(m.id);
            }

            let changed = false;
            for (const threadDoc of snap.docs) {
              const td = threadDoc.data() as Record<string, unknown>;
              const threadUid = String(td.uid ?? threadDoc.id);
              const updatedMs =
                (td.updated_at as { toMillis?: () => number } | undefined)?.toMillis?.() ?? 0;
              const cloudUnread = Math.max(
                0,
                Math.floor(Number(td.unread_by_admin ?? 0) || 0)
              );
              const lastMsgText = String(td.last_message ?? '');
              const cloudHidden = Boolean(td.is_hidden);
              const cloudUserName = String(td.user_name ?? '').trim();
              const cloudUserPhone = String(td.user_phone ?? '').trim();
              const threadStateKey = `${updatedMs}|${cloudUnread}|${cloudHidden ? 1 : 0}|${cloudUserName}|${cloudUserPhone}|${lastMsgText.slice(0, 64)}`;
              if (lastSeenThreadKey.get(threadUid) === threadStateKey) {
                continue;
              }
              lastSeenThreadKey.set(threadUid, threadStateKey);

              const msgsSnap = await getDocs(
                query(
                  collection(db, 'chats', threadUid, 'messages'),
                  orderBy('timestamp', 'desc'),
                  limit(30)
                )
              );
              const orderedDocs = [...msgsSnap.docs].reverse();
              const existingLocal = localThreadByUid.get(threadUid);
              const existingReadMsgIds = new Set<string>(
                (existingLocal?.messages ?? [])
                  .filter((m) => !m.isAdmin && m.deliveryStatus === 'READ')
                  .map((m) => m.id)
              );

              const parsedCloudMessages = orderedDocs
                .map((msgDoc) => {
                  const md = msgDoc.data() as Record<string, unknown>;
                  const text = String(md.text ?? '').trim();
                  if (!text) return null;
                  const tsMillis =
                    ((md.timestamp as { toMillis?: () => number } | undefined)?.toMillis?.() ??
                      updatedMs) ||
                    Date.now();
                  const isFromAdmin = Boolean(md.is_admin);
                  const mediaType: 'IMAGE' | 'AUDIO' | undefined =
                    md.media_type === 'IMAGE'
                      ? 'IMAGE'
                      : md.media_type === 'AUDIO'
                      ? 'AUDIO'
                      : undefined;
                  const mediaDataUrl =
                    mediaType && typeof md.media_data_url === 'string'
                      ? md.media_data_url
                      : undefined;
                  const mediaMimeType =
                    mediaType && typeof md.media_mime_type === 'string'
                      ? md.media_mime_type
                      : undefined;
                  const mediaDurationSeconds =
                    mediaType && typeof md.media_duration_seconds === 'number'
                      ? md.media_duration_seconds
                      : undefined;
                  const mediaFileName =
                    mediaType && typeof md.media_file_name === 'string'
                      ? md.media_file_name
                      : undefined;
                  return {
                    id: msgDoc.id,
                    senderId: String(
                      md.sender_id ?? (isFromAdmin ? 'mt_admin' : threadUid)
                    ),
                    isAdmin: isFromAdmin,
                    text,
                    timestampMillis: tsMillis,
                    mediaType,
                    mediaDataUrl,
                    mediaMimeType,
                    mediaDurationSeconds,
                    mediaFileName,
                  };
                })
                .filter((item): item is NonNullable<typeof item> => Boolean(item));

              const reconciled = reconcileCloudThreadUnreadByAdmin({
                cloudUnread,
                messages: parsedCloudMessages,
                localLastReadMillis: getLocalAdminThreadLastReadMillis(threadUid),
                existingReadMessageIds: existingReadMsgIds,
              });

              let insertedForThread = false;
              for (const parsedMsg of parsedCloudMessages) {
                if (knownMsgIds.has(parsedMsg.id)) continue;
                knownMsgIds.add(parsedMsg.id);
                const isUnreadCustomerMsg =
                  !parsedMsg.isAdmin &&
                  reconciled.unreadCustomerMessageIds.has(parsedMsg.id);
                await saveLocalSupportMessage({
                  threadUid,
                  userName: String(td.user_name ?? 'مشترك نيترو'),
                  userPhone: String(td.user_phone ?? ''),
                  isHidden: cloudHidden,
                  message: {
                    id: parsedMsg.id,
                    senderId: parsedMsg.senderId,
                    isAdmin: parsedMsg.isAdmin,
                    text: parsedMsg.text,
                    timestampMillis: parsedMsg.timestampMillis,
                    deliveryStatus: parsedMsg.isAdmin
                      ? 'DELIVERED'
                      : isUnreadCustomerMsg
                      ? 'DELIVERED'
                      : 'READ',
                    syncState: 'SYNCED',
                    ...(parsedMsg.mediaType && parsedMsg.mediaDataUrl
                      ? {
                          mediaType: parsedMsg.mediaType,
                          mediaDataUrl: parsedMsg.mediaDataUrl,
                          ...(parsedMsg.mediaMimeType
                            ? { mediaMimeType: parsedMsg.mediaMimeType }
                            : {}),
                          ...(typeof parsedMsg.mediaDurationSeconds === 'number'
                            ? { mediaDurationSeconds: parsedMsg.mediaDurationSeconds }
                            : {}),
                          ...(parsedMsg.mediaFileName
                            ? { mediaFileName: parsedMsg.mediaFileName }
                            : {}),
                        }
                      : {}),
                  },
                  incrementUnreadForAdmin: false,
                  queueForSync: false,
                });
                insertedForThread = true;
                changed = true;
              }

              if (Boolean(existingLocal?.isHidden) !== cloudHidden) {
                await setLocalThreadHiddenState({
                  threadUid,
                  isHidden: cloudHidden,
                  userName: cloudUserName || 'مشترك نيترو',
                  userPhone: cloudUserPhone,
                });
                changed = true;
              } else if (
                existingLocal &&
                ((cloudUserName && existingLocal.userName !== cloudUserName) ||
                  (cloudUserPhone && existingLocal.userPhone !== cloudUserPhone))
              ) {
                const infoUpdated = await updateLocalThreadCustomerInfo({
                  threadUid,
                  userName: cloudUserName || undefined,
                  userPhone: cloudUserPhone || undefined,
                });
                if (infoUpdated) {
                  changed = true;
                }
              }

              // Keep local unread counter strictly synchronized with reconciled unread messages
              // so read/answered/historical messages never inflate the Support Messages badge.
              if (reconciled.effectiveUnread === 0) {
                if (
                  insertedForThread ||
                  (existingLocal && existingLocal.unreadByAdmin > 0)
                ) {
                  await updateLocalThreadReadStatus(threadUid);
                  changed = true;
                }
                if (reconciled.shouldSelfHealCloudZero && cloudUnread > 0) {
                  void markCloudSupportThreadReadByAdmin(threadUid);
                }
              } else {
                const updatedUnread = await setLocalThreadUnreadByAdmin(
                  threadUid,
                  reconciled.effectiveUnread
                );
                if (updatedUnread) {
                  changed = true;
                }
              }
            }

            if (changed && !disposed) {
              await params.onHydrate?.();
            }
          } catch {
            // Non-fatal: relaySyncService remains active as backup
          }
        })();
      },
      () => undefined
    );

    return () => {
      disposed = true;
      unsubAdminChats();
    };
  }

  // Customer real-time listener on own /chats/{uid}/messages
  let disposed = false;
  const unsubCustomerMsgs = onSnapshot(
    query(
      collection(db, 'chats', cleanUid, 'messages'),
      orderBy('timestamp', 'desc'),
      limit(40)
    ),
    (snap) => {
      if (disposed || snap.empty) return;
      void (async () => {
        try {
          const localThreads = await loadLocalSupportThreads();
          const knownMsgIds = new Set<string>();
          let existingName = 'مشترك نيترو';
          let existingPhone = '';
          for (const t of localThreads) {
            if (t.uid === cleanUid) {
              existingName = t.userName || existingName;
              existingPhone = t.userPhone || existingPhone;
            }
            for (const m of t.messages) knownMsgIds.add(m.id);
          }

          let changed = false;
          const orderedDocs = [...snap.docs].reverse();
          for (const msgDoc of orderedDocs) {
            if (knownMsgIds.has(msgDoc.id)) continue;
            const md = msgDoc.data() as Record<string, unknown>;
            const text = String(md.text ?? '').trim();
            if (!text) continue;
            knownMsgIds.add(msgDoc.id);
            const tsMillis =
              (md.timestamp as { toMillis?: () => number } | undefined)?.toMillis?.() ??
              Date.now();
            const isFromAdmin = Boolean(md.is_admin);
            const mediaType =
              md.media_type === 'IMAGE' || md.media_type === 'AUDIO'
                ? md.media_type
                : undefined;
            const mediaDataUrl =
              mediaType && typeof md.media_data_url === 'string'
                ? md.media_data_url
                : undefined;
            const mediaMimeType =
              mediaType && typeof md.media_mime_type === 'string'
                ? md.media_mime_type
                : undefined;
            const mediaDurationSeconds =
              mediaType && typeof md.media_duration_seconds === 'number'
                ? md.media_duration_seconds
                : undefined;
            const mediaFileName =
              mediaType && typeof md.media_file_name === 'string'
                ? md.media_file_name
                : undefined;
            await saveLocalSupportMessage({
              threadUid: cleanUid,
              userName: existingName,
              userPhone: existingPhone,
              message: {
                id: msgDoc.id,
                senderId: String(md.sender_id ?? (isFromAdmin ? 'mt_admin' : cleanUid)),
                isAdmin: isFromAdmin,
                text,
                timestampMillis: tsMillis,
                deliveryStatus: 'DELIVERED',
                syncState: 'SYNCED',
                ...(mediaType && mediaDataUrl
                  ? {
                      mediaType,
                      mediaDataUrl,
                      ...(mediaMimeType ? { mediaMimeType } : {}),
                      ...(typeof mediaDurationSeconds === 'number'
                        ? { mediaDurationSeconds }
                        : {}),
                      ...(mediaFileName ? { mediaFileName } : {}),
                    }
                  : {}),
              },
              incrementUnreadForAdmin: false,
              queueForSync: false,
            });
            changed = true;
          }

          if (changed && !disposed) {
            await params.onHydrate?.();
          }
        } catch {
          // Non-fatal fallback
        }
      })();
    },
    () => undefined
  );

  return () => {
    disposed = true;
    unsubCustomerMsgs();
  };
}

export async function runHybridManualSync(params: {
  uid: string;
  isAdmin: boolean;
  activeVoucherCode?: string;
  forceCloudCustomersSync?: boolean;
  skipMonitorMetrics?: boolean;
  onStatusChange?: (status: SyncRelayLifecycleStatus) => void;
  onHydrate?: () => Promise<void>;
}): Promise<ClientSyncReport> {
  const online = typeof navigator === 'undefined' ? true : navigator.onLine !== false;
  if (!online) {
    const pending = await loadPendingSyncQueue();
    return {
      lastSyncedAtMillis: await getSettingValue<number | null>('last_synced_at', null),
      sentCount: 0,
      receivedCount: 0,
      failedCount: pending.length,
      pendingCount: pending.length,
      connectionState: 'offline',
      latestStatus: pending.length > 0 ? 'LOCAL_SAVED' : 'FAILED',
      lastError: 'لا يوجد اتصال بالشبكة حالياً — التغييرات محفوظة محلياً وستُرسل فور عودة الاتصال.',
    };
  }

  let latestStatus: SyncRelayLifecycleStatus = 'SENDING';
  const track = (s: SyncRelayLifecycleStatus) => {
    latestStatus = s;
    params.onStatusChange?.(s);
  };

  let remoteTombstonesPulled = 0;
  let pendingCloudDeleteRetryFailures = 0;
  let cloudCustomersPulled = 0;
  if (params.isAdmin) {
    try {
      const retryRes = await processPendingWinnerCloudDeletions(params.uid);
      pendingCloudDeleteRetryFailures = retryRes.failedIdsCount;
      remoteTombstonesPulled = await pullRemoteWinnerTombstones();
    } catch {
      // Non-fatal tombstone sync error; continue regular relay push/pull
    }
    try {
      cloudCustomersPulled = await syncCloudUsersToLocalAdminCustomers({
        force: params.forceCloudCustomersSync,
      });
    } catch {
      // Non-fatal cloud users pull error
    }
  }

  const pushRes = await pushPendingOutboxToRelay({
    senderUid: params.uid,
    isAdmin: params.isAdmin,
    onStatusChange: track,
  });

  const pendingSupportFlush = await flushPendingSupportChatMessagesToCloud({
    actorUid: params.uid,
    isAdmin: params.isAdmin,
  });

  let pullRes = { receivedCount: 0, failedCount: 0 };
  let pullError: string | null = null;
  try {
    pullRes = await pullAndAckIncomingRelayEvents({
      receiverUid: params.uid,
      isAdmin: params.isAdmin,
      activeVoucherCode: params.activeVoucherCode,
      onStatusChange: track,
      onHydrate: params.onHydrate,
    });
  } catch (err) {
    pullRes = { receivedCount: 0, failedCount: 1 };
    pullError = formatArabicSyncError(err);
    track('FAILED');
  }

  if (
    (remoteTombstonesPulled > 0 ||
      cloudCustomersPulled > 0 ||
      pendingSupportFlush.flushedCount > 0) &&
    params.onHydrate
  ) {
    await params.onHydrate();
  }

  const remainingAll = await loadPendingSyncQueue();
  const remaining = remainingAll.filter(
    (item) => !item.ownerUid || item.ownerUid === params.uid
  );
  const totalFailed =
    pushRes.failedCount +
    pullRes.failedCount +
    pendingCloudDeleteRetryFailures +
    pendingSupportFlush.failedCount;
  const now = Date.now();
  if (totalFailed === 0) {
    await setSettingValue('last_synced_at', now);
    latestStatus = 'SYNCED';
  }

  if (params.isAdmin && !params.skipMonitorMetrics) {
    try {
      const size = await measureLocalDbSizeSummary();
      const relaySummary = await fetchRelayMonitorSummary();
      await recordDbSizeHistorySnapshot(size.totalBytes, relaySummary.estimatedBytes);
    } catch {
      // Metrics snapshot failure must not mark sync as failed
    }
  }

  return {
    lastSyncedAtMillis: await getSettingValue<number | null>('last_synced_at', null),
    sentCount: pushRes.sentCount,
    receivedCount: pullRes.receivedCount + remoteTombstonesPulled,
    failedCount: totalFailed,
    pendingCount: remaining.length,
    connectionState: 'online',
    latestStatus,
    lastError: pushRes.lastError ?? pullError,
  };
}

export async function fetchRelayMonitorSummary(): Promise<RelayMonitorSummary> {
  const ttlHours = await getRelayTtlHours();
  const lastCleanup = await getSettingValue<number | null>('last_relay_cleanup_at', null);
  const base: RelayMonitorSummary = {
    docCount: 0,
    estimatedBytes: 0,
    pendingCount: 0,
    ackedCount: 0,
    failedCount: 0,
    expiredCount: 0,
    lastCleanupAtMillis: lastCleanup,
    ttlHours,
    estimatedNoticeAr:
      'قيمة تقديرية محسوبة من وثائق sync_relay النشطة داخل التطبيق وليست قراءة فوترة Cloud Firestore الكلية.',
  };

  try {
    const snap = await getDocs(collection(db, 'sync_relay'));
    const now = Date.now();
    let estBytes = 0;
    let pending = 0;
    let acked = 0;
    let expired = 0;

    for (const d of snap.docs) {
      const data = d.data();
      estBytes += estimateJsonUtf8Bytes(data) + 128;
      const expMs = data.expiresAt?.toMillis?.() ?? 0;
      if (expMs > 0 && expMs <= now) expired += 1;
      if (data.deliveryStatus === 'ACK_SAVED') acked += 1;
      else pending += 1;
    }

    const queue = await loadAllSyncQueueItems();
    const failedCount = queue.filter((q) => !q.synced && (q.attempts ?? 0) > 0).length;

    return {
      ...base,
      docCount: snap.size,
      estimatedBytes: estBytes,
      pendingCount: pending,
      ackedCount: acked,
      failedCount,
      expiredCount: expired,
    };
  } catch {
    return base;
  }
}

export async function cleanupAckedAndExpiredRelayDocs(): Promise<{
  deletedCount: number;
  freedEstimatedBytes: number;
}> {
  const snap = await getDocs(collection(db, 'sync_relay'));
  const now = Date.now();
  let deletedCount = 0;
  let freedEstimatedBytes = 0;

  for (const d of snap.docs) {
    const data = d.data();
    const expMs = data.expiresAt?.toMillis?.() ?? 0;
    if (data.deliveryStatus === 'ACK_SAVED' || (expMs > 0 && expMs <= now)) {
      freedEstimatedBytes += estimateJsonUtf8Bytes(data) + 128;
      await deleteDoc(doc(db, 'sync_relay', d.id));
      deletedCount += 1;
    }
  }

  const queue = await loadAllSyncQueueItems();
  for (const item of queue) {
    if (item.synced) {
      await deleteSyncQueueItem(item.id);
    }
  }

  await setSettingValue('last_relay_cleanup_at', now);
  const size = await measureLocalDbSizeSummary();
  await appendDbOperationLog({
    operationType: 'relay_cleanup',
    reason: 'تنظيف وثائق sync_relay المستلمة والمنتهية الصلاحية',
    sizeBeforeBytes: size.totalBytes,
    sizeAfterBytes: size.totalBytes,
    freedBytes: freedEstimatedBytes,
    deletedRecordsCount: deletedCount,
    details: `تم حذف ${deletedCount} وثيقة مؤقتة من Firestore sync_relay (~${freedEstimatedBytes} بايت تقديري).`,
  });

  return { deletedCount, freedEstimatedBytes };
}

// ====================== SECTION 8: SAFE ONE-TIME LEGACY DATA MIGRATION ======================

export async function inspectLegacyFirestoreCounts(): Promise<LegacyMigrationCounts> {
  const [usersSnap, winnersSnap, chatsSnap] = await Promise.all([
    getDocs(collection(db, 'users')),
    getDocs(collection(db, 'game_winners')),
    getDocs(collection(db, 'chats')),
  ]);

  let dailyUsage = 0;
  let vouchers = 0;
  for (const u of usersSnap.docs) {
    const [dSnap, vSnap] = await Promise.all([
      getDocs(collection(db, 'users', u.id, 'daily_usage')),
      getDocs(collection(db, 'users', u.id, 'vouchers')),
    ]);
    dailyUsage += dSnap.size;
    vouchers += vSnap.size;
  }

  let chatMessages = 0;
  for (const c of chatsSnap.docs) {
    const mSnap = await getDocs(collection(db, 'chats', c.id, 'messages'));
    chatMessages += mSnap.size;
  }

  return {
    users: usersSnap.size,
    dailyUsage,
    vouchers,
    gameWinners: winnersSnap.size,
    chatThreads: chatsSnap.size,
    chatMessages,
  };
}

export async function migrateLegacyFirestoreToLocalMaster(): Promise<LegacyMigrationSummary> {
  const sizeBefore = await measureLocalDbSizeSummary();
  const preCounts = await inspectLegacyFirestoreCounts();
  const errors: string[] = [];

  const usersSnap = await getDocs(collection(db, 'users'));
  for (const u of usersSnap.docs) {
    try {
      const data = u.data();
      const uid = String(data.uid ?? u.id);
      const [dSnap, vSnap] = await Promise.all([
        getDocs(collection(db, 'users', u.id, 'daily_usage')),
        getDocs(collection(db, 'users', u.id, 'vouchers')),
      ]);

      const dailyRecords: DailyUsagePoint[] = [];
      for (const ds of dSnap.docs) {
        const dd = ds.data();
        const pt: DailyUsagePoint = {
          date: String(dd.date ?? ds.id),
          voucherCode: String(dd.voucher_code ?? ''),
          bytesUsed: Number(dd.bytes_used ?? 0),
          secondsUsed: Number(dd.seconds_used ?? 0),
        };
        dailyRecords.push(pt);
        await saveLocalDailyUsagePoint(pt);
      }

      const existingVouchers = await loadLocalUsedVouchers();
      const migratedVouchers: UsedVoucherRecord[] = [];
      for (const vs of vSnap.docs) {
        const vd = vs.data();
        const code = String(vd.voucher_code ?? vs.id);
        if (!existingVouchers.some((ev) => ev.voucherCode === code)) {
          migratedVouchers.push({
            id: code,
            voucherCode: code,
            maskedCode: code.length > 4 ? `${code.slice(0, 2)}****${code.slice(-2)}` : code,
            packageName: String(vd.speed_profile ?? 'ترحيل سحابي'),
            speedProfile: String(vd.speed_profile ?? ''),
            status: vd.status === 'ACTIVE' ? 'ACTIVE' : vd.status === 'EXHAUSTED' ? 'EXHAUSTED' : 'ENDED',
            firstLoginAtMillis: Number(vd.saved_at?.toMillis?.() ?? Date.now()),
            lastUsedAtMillis: Number(vd.updated_at?.toMillis?.() ?? Date.now()),
            totalBytesUsed: 0,
            downloadBytesUsed: 0,
            uploadBytesUsed: 0,
            remainBytes: Number(vd.remain_bytes ?? 0),
            sessionsCount: 1,
          });
        }
      }
      if (migratedVouchers.length > 0) {
        await saveLocalUsedVouchers([...existingVouchers, ...migratedVouchers]);
      }

      const totalBytes = dailyRecords.reduce((s, r) => s + r.bytesUsed, 0);
      const migratedRole = data.role === 'admin' ? 'admin' : 'user';
      const migratedEmail = String(data.email ?? '');
      if (isAdminAccountRecord({ role: migratedRole, email: migratedEmail })) {
        continue;
      }
      await upsertLocalCustomer(
        {
          uid,
          fullName: String(data.full_name ?? ''),
          email: migratedEmail,
          phone: String(data.phone ?? ''),
          role: migratedRole,
          isDeleted: Boolean(data.is_deleted),
          remainingAttempts: Number(data.remaining_game_attempts ?? 3),
          totalAttempts: Math.max(3, Number(data.remaining_game_attempts ?? 3)),
          activeVoucher: dailyRecords[dailyRecords.length - 1]?.voucherCode || '—',
          bytesUsedTotal: totalBytes,
          remainBytesTotal: Number(dSnap.docs[dSnap.docs.length - 1]?.data()?.remain_bytes ?? 0),
          sessionTimeLeft: 'مرحّل للمركز المحلي',
          dailyRecords,
          createdAtMillis: Number(data.created_at?.toMillis?.() ?? Date.now()),
          lastSyncedAtMillis: Date.now(),
          usedVouchersCount: Math.max(migratedVouchers.length, dailyRecords.length > 0 ? 1 : 0),
          syncStatus: 'SYNCED',
        },
        false
      );
    } catch (err) {
      errors.push(`User ${u.id}: ${err instanceof Error ? err.message : 'خطأ ترحيل'}`);
    }
  }

  try {
    await pullRemoteWinnerTombstones();
  } catch {
    // Non-fatal if remote tombstones cannot be fetched before migration
  }

  let skippedTombstonedWinners = 0;
  const winnersSnap = await getDocs(collection(db, 'game_winners'));
  for (const w of winnersSnap.docs) {
    try {
      if (await isWinnerTombstoned(w.id)) {
        skippedTombstonedWinners += 1;
        continue;
      }
      const wd = w.data();
      const saved = await saveLocalWinner(
        {
          id: w.id,
          uid: String(wd.uid ?? ''),
          userName: String(wd.user_name ?? ''),
          userPhone: String(wd.user_phone ?? ''),
          sourceVoucher: String(wd.source_voucher ?? ''),
          sourceProfile: String(wd.source_profile ?? ''),
          freeVoucher: String(wd.free_voucher ?? ''),
          prizeProfile: String(wd.source_profile ?? 'هدية نيترو'),
          gameType: wd.game_type === 'ARROW' ? 'ARROW' : 'WHEEL',
          wonAtMillis: Number(wd.won_at?.toMillis?.() ?? Date.now()),
          deliveryStatus: 'DELIVERED',
        },
        false
      );
      if (!saved) {
        skippedTombstonedWinners += 1;
      }
    } catch (err) {
      errors.push(`Winner ${w.id}: ${err instanceof Error ? err.message : 'خطأ ترحيل'}`);
    }
  }

  const chatsSnap = await getDocs(collection(db, 'chats'));
  for (const c of chatsSnap.docs) {
    try {
      const cd = c.data();
      const mSnap = await getDocs(collection(db, 'chats', c.id, 'messages'));
      for (const m of mSnap.docs) {
        const md = m.data();
        await saveLocalSupportMessage({
          threadUid: String(cd.uid ?? c.id),
          userName: String(cd.user_name ?? 'مشترك نيترو'),
          userPhone: String(cd.user_phone ?? ''),
          message: {
            id: m.id,
            senderId: String(md.sender_id ?? c.id),
            isAdmin: Boolean(md.is_admin),
            text: String(md.text ?? ''),
            timestampMillis: Number(md.timestamp?.toMillis?.() ?? Date.now()),
            deliveryStatus: 'DELIVERED',
            syncState: 'SYNCED',
          },
          incrementUnreadForAdmin: false,
          queueForSync: false,
        });
      }
    } catch (err) {
      errors.push(`Chat ${c.id}: ${err instanceof Error ? err.message : 'خطأ ترحيل'}`);
    }
  }

  const postLocalCounts = await getLegacySyncCounts();
  const adjustedPreCounts: LegacyMigrationCounts = {
    ...preCounts,
    gameWinners: Math.max(0, preCounts.gameWinners - skippedTombstonedWinners),
  };
  const check = verifyLegacyMigrationIntegrity(adjustedPreCounts, postLocalCounts);
  const sizeAfter = await measureLocalDbSizeSummary();

  await appendDbOperationLog({
    operationType: 'legacy_migration',
    reason: 'ترحيل البيانات التاريخية من Firestore إلى قاعدة المدير المحلية',
    sizeBeforeBytes: sizeBefore.totalBytes,
    sizeAfterBytes: sizeAfter.totalBytes,
    freedBytes: 0,
    deletedRecordsCount: 0,
    details: `تم فحص وترحيل ${preCounts.users} عميل، ${preCounts.dailyUsage} يوم، ${adjustedPreCounts.gameWinners} فائز (استبعاد ${skippedTombstonedWinners} محذوفاً)، ${preCounts.chatMessages} رسالة (${check.matched ? 'تطابق مؤكد' : check.mismatches.join('؛ ')}). لم يتم حذف أي بيانات سحابية تلقائياً.`,
  });

  return {
    executedAtMillis: Date.now(),
    preCounts: adjustedPreCounts,
    postLocalCounts,
    matched: check.matched && errors.length === 0,
    errors: [...errors, ...check.mismatches],
    legacyCleanupExecuted: false,
  };
}

/**
 * Separate, explicit post-verification legacy cleanup: removes ONLY non-auth legacy usage/vouchers/winners/chats
 * after MT confirms local migration verification succeeded (NEVER deletes /users or /admins auth profiles).
 */
export async function cleanupVerifiedLegacyFirestoreCollections(): Promise<{
  deletedDocsCount: number;
}> {
  let deletedDocsCount = 0;
  const usersSnap = await getDocs(collection(db, 'users'));
  for (const u of usersSnap.docs) {
    const [dSnap, vSnap] = await Promise.all([
      getDocs(collection(db, 'users', u.id, 'daily_usage')),
      getDocs(collection(db, 'users', u.id, 'vouchers')),
    ]);
    for (const d of dSnap.docs) {
      await deleteDoc(doc(db, 'users', u.id, 'daily_usage', d.id));
      deletedDocsCount += 1;
    }
    for (const v of vSnap.docs) {
      await deleteDoc(doc(db, 'users', u.id, 'vouchers', v.id));
      deletedDocsCount += 1;
    }
  }

  const winnersSnap = await getDocs(collection(db, 'game_winners'));
  for (const w of winnersSnap.docs) {
    await deleteDoc(doc(db, 'game_winners', w.id));
    deletedDocsCount += 1;
  }

  const chatsSnap = await getDocs(collection(db, 'chats'));
  for (const c of chatsSnap.docs) {
    const mSnap = await getDocs(collection(db, 'chats', c.id, 'messages'));
    for (const m of mSnap.docs) {
      await deleteDoc(doc(db, 'chats', c.id, 'messages', m.id));
      deletedDocsCount += 1;
    }
    await deleteDoc(doc(db, 'chats', c.id));
    deletedDocsCount += 1;
  }

  const size = await measureLocalDbSizeSummary();
  await appendDbOperationLog({
    operationType: 'delete_data',
    reason: 'تنظيف السجلات التاريخية من Firestore بعد التحقق من الترحيل المحلي',
    sizeBeforeBytes: size.totalBytes,
    sizeAfterBytes: size.totalBytes,
    freedBytes: 0,
    deletedRecordsCount: deletedDocsCount,
    details: `تم حذف ${deletedDocsCount} وثيقة تشغيلية قديمة من Firestore (مع الإبقاء التام على /users و/admins للمصادقة).`,
  });

  return { deletedDocsCount };
}

export interface CloudWinnerDeleteResult {
  deletedDocsCount: number;
  confirmedIdsCount: number;
  pendingIdsCount: number;
  failedIdsCount: number;
  isOnline: boolean;
  failedCount: number;
}

export async function pullRemoteWinnerTombstones(): Promise<number> {
  const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine !== false;
  if (!isOnline) return 0;

  try {
    const snap = await getDocs(collection(db, 'winner_tombstones'));
    if (snap.metadata.fromCache && snap.docs.length === 0) {
      return 0;
    }
    const incoming: WinnerTombstoneRecord[] = snap.docs
      .map((d): WinnerTombstoneRecord | null => {
        const data = d.data();
        const winId = String(data.win_id ?? d.id).trim();
        if (!winId) return null;
        const deletedAtMillis =
          Number(data.deleted_at_millis ?? data.deleted_at?.toMillis?.() ?? Date.now()) ||
          Date.now();
        return {
          winId,
          deletedAtMillis,
          deletedByUid: String(data.deleted_by_uid ?? 'mt-admin'),
          cloudDeleteStatus: 'DONE',
          attempts: 1,
          lastAttemptMillis: Date.now(),
          lastError: null,
        };
      })
      .filter((x): x is WinnerTombstoneRecord => x !== null);

    if (incoming.length === 0) return 0;
    await applyIncomingWinnerTombstones(incoming);
    return incoming.length;
  } catch {
    return 0;
  }
}

export async function deleteCloudWheelWinnersByIds(
  winIds: string[],
  actorUid?: string
): Promise<CloudWinnerDeleteResult> {
  const uniqueIds = Array.from(
    new Set(winIds.map((id) => id.trim()).filter(Boolean))
  );
  const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine !== false;
  const resolvedActorUid = auth.currentUser?.uid || actorUid || 'mt-admin';

  if (uniqueIds.length === 0) {
    return {
      deletedDocsCount: 0,
      confirmedIdsCount: 0,
      pendingIdsCount: 0,
      failedIdsCount: 0,
      isOnline,
      failedCount: 0,
    };
  }

  if (!isOnline) {
    for (const winId of uniqueIds) {
      await updateWinnerTombstoneCloudState({
        winId,
        status: 'PENDING',
        deletedByUid: resolvedActorUid,
        incrementAttempt: false,
        lastError: 'غير متصل بالإنترنت — بانتظار المزامنة',
      });
    }
    return {
      deletedDocsCount: 0,
      confirmedIdsCount: 0,
      pendingIdsCount: uniqueIds.length,
      failedIdsCount: 0,
      isOnline: false,
      failedCount: 0,
    };
  }

  let deletedDocsCount = 0;
  let failedCount = 0;
  let confirmedIdsCount = 0;
  let failedIdsCount = 0;

  let relayDocsByTargetId = new Map<string, string[]>();
  let relayFetchFailed = false;
  try {
    const idSet = new Set(uniqueIds);
    const paIdToWinId = new Map(uniqueIds.map((id) => [`pa_${id}`, id]));
    const relaySnap = await getDocs(collection(db, 'sync_relay'));
    for (const relayDoc of relaySnap.docs) {
      const data = relayDoc.data();
      const evType = String(data.eventType ?? '');
      if (evType !== 'WHEEL_WIN' && evType !== 'PRIZE_ASSIGNMENT') continue;
      const entityId = String(data.entityId ?? '');
      let matchedWinId: string | null = null;
      if (idSet.has(entityId)) {
        matchedWinId = entityId;
      } else if (paIdToWinId.has(entityId)) {
        matchedWinId = paIdToWinId.get(entityId) ?? null;
      } else {
        try {
          const parsed = JSON.parse(String(data.payload ?? '{}')) as Record<string, unknown>;
          const pId = typeof parsed.id === 'string' ? parsed.id : '';
          const pWinId = typeof parsed.winId === 'string' ? parsed.winId : '';
          if (idSet.has(pId)) matchedWinId = pId;
          else if (idSet.has(pWinId)) matchedWinId = pWinId;
        } catch {
          matchedWinId = null;
        }
      }
      if (matchedWinId) {
        const list = relayDocsByTargetId.get(matchedWinId) ?? [];
        list.push(relayDoc.id);
        relayDocsByTargetId.set(matchedWinId, list);
      }
    }
  } catch {
    relayFetchFailed = true;
  }

  for (const winId of uniqueIds) {
    let winError: string | null = null;

    for (const coll of ['game_winners', 'public_winners'] as const) {
      try {
        await deleteDoc(doc(db, coll, winId));
        deletedDocsCount += 1;
      } catch (err) {
        failedCount += 1;
        winError = err instanceof Error ? err.message : 'تعذر حذف سجل الفائز سحابياً';
      }
    }

    // Write authoritative cloud tombstone so other admin devices never resurrect deleted winners
    try {
      await setDoc(doc(db, 'winner_tombstones', winId), {
        win_id: winId,
        deleted_by_uid: resolvedActorUid,
        deleted_at: serverTimestamp(),
        deleted_at_millis: Date.now(),
      });
    } catch (err) {
      failedCount += 1;
      winError =
        winError ??
        (err instanceof Error ? err.message : 'تعذر تسجيل Tombstone سحابياً');
    }

    const matchingRelayDocIds = relayDocsByTargetId.get(winId) ?? [];
    for (const relayDocId of matchingRelayDocIds) {
      try {
        await deleteDoc(doc(db, 'sync_relay', relayDocId));
        deletedDocsCount += 1;
      } catch (err) {
        failedCount += 1;
        winError =
          winError ??
          (err instanceof Error ? err.message : 'تعذر تنظيف وسيط المزامنة لهذا الفائز');
      }
    }

    if (relayFetchFailed && !winError) {
      winError = 'تعذر فحص sync_relay لتنظيف الأحداث المؤقتة المرتبطة';
    }

    if (!winError) {
      confirmedIdsCount += 1;
      await updateWinnerTombstoneCloudState({
        winId,
        status: 'DONE',
        deletedByUid: resolvedActorUid,
        incrementAttempt: true,
        lastError: null,
      });
    } else {
      failedIdsCount += 1;
      await updateWinnerTombstoneCloudState({
        winId,
        status: 'FAILED',
        deletedByUid: resolvedActorUid,
        incrementAttempt: true,
        lastError: winError,
      });
    }
  }

  return {
    deletedDocsCount,
    confirmedIdsCount,
    pendingIdsCount: 0,
    failedIdsCount,
    isOnline: true,
    failedCount,
  };
}

export async function processPendingWinnerCloudDeletions(
  actorUid?: string
): Promise<CloudWinnerDeleteResult> {
  const pending = await loadPendingWinnerCloudDeleteTombstones();
  if (pending.length === 0) {
    const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine !== false;
    return {
      deletedDocsCount: 0,
      confirmedIdsCount: 0,
      pendingIdsCount: 0,
      failedIdsCount: 0,
      isOnline,
      failedCount: 0,
    };
  }
  return deleteCloudWheelWinnersByIds(
    pending.map((t) => t.winId),
    actorUid
  );
}
