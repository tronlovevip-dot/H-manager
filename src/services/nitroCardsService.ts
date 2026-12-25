import {
  collection,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  updateDoc,
  where,
} from 'firebase/firestore';
import type {
  NitroCardPendingOp,
  NitroGameStatsSummary,
  NitroPrizeBackorderRecord,
  NitroScratchCardRecord,
  NitroScratchRoundPublicState,
  UserMyPrizeRecord,
} from '../types/nitroFeatures';
import {
  buildOfflineRevealPendingOp,
  NITRO_CARDS_OFFLINE_BLOCKED_MESSAGE_AR,
  reconcilePendingOpsWithServerRound,
} from '../utils/nitroCardsEngine';
import {
  dedupeCustomerGifts,
  softDeleteCustomerGiftInList,
} from '../utils/nitroGiftBoxLogic';
import { isBundledAndroidWebView } from '../utils/apiBaseUrl';
import {
  isNitroApiOriginMarkedStaticSpa,
  isNitroApiOriginTemporarilyUnreachable,
  resolveNitroOnlineStatus,
  tryFetchNitroJsonApi,
} from '../utils/nitroApiTransport';
import { mapNitroDirectFirestoreErrorAr } from '../utils/nitroDirectErrorLogic';
import {
  adminPublishFulfilledPrizeToCloudDirect,
  createNitroCardRoundDirect,
  fetchActiveNitroCardRoundDirect,
  isFirestoreConnectivityError,
  revealNitroCardDirect,
} from './nitroCardsDirectFirestore';
import { auth, db } from './firebaseClient';
import {
  autoFulfillLocalBackordersAfterRestock,
  enqueueSyncEvent,
  loadLatestLocalNitroCardRoundForUser,
  loadLocalNitroCardPendingOps,
  loadLocalNitroCardRecords,
  loadLocalPrizeBackorders,
  loadLocalUserMyPrizes,
  saveLocalNitroCardPendingOp,
  saveLocalNitroCardRecord,
  saveLocalNitroCardRound,
  saveLocalUserMyPrize,
} from './localNitroDb';

export interface ActiveRoundApiResponse {
  ok: boolean;
  hasActiveRound?: boolean;
  round: NitroScratchRoundPublicState | null;
  remainingAttempts: number;
  outOfAttempts: boolean;
  canCreateNewRound: boolean;
  gameEnabled?: boolean;
  revealThresholdPercent?: number;
  offlineFallback?: boolean;
  messageAr?: string;
}

export interface CreateRoundApiResponse {
  ok: boolean;
  reusedActiveRound?: boolean;
  round?: NitroScratchRoundPublicState;
  remainingAttempts?: number;
  outOfAttempts?: boolean;
  gameEnabled?: boolean;
  revealThresholdPercent?: number;
  errorCode?: string;
  messageAr: string;
}

export interface RevealCardApiResponse {
  ok: boolean;
  offlineQueued?: boolean;
  idempotentReplay?: boolean;
  attemptDeducted?: boolean;
  cardRecord?: NitroScratchCardRecord;
  backorderCreated?: NitroPrizeBackorderRecord | null;
  round?: NitroScratchRoundPublicState | null;
  remainingAttempts?: number;
  gameEnabled?: boolean;
  revealThresholdPercent?: number;
  errorCode?: string;
  diagCode?: string;
  messageAr: string;
}

function isBrowserOnline(): boolean {
  return resolveNitroOnlineStatus();
}

async function safeSaveLocalRound(round: NitroScratchRoundPublicState): Promise<void> {
  try {
    await saveLocalNitroCardRound(round);
  } catch {
    // Non-fatal: Android WebView IndexedDB errors must never block cloud round state
  }
}

async function safeLoadLatestLocalRound(
  uid: string
): Promise<NitroScratchRoundPublicState | null> {
  try {
    return await loadLatestLocalNitroCardRoundForUser(uid);
  } catch {
    return null;
  }
}

async function safeSaveLocalPendingOp(op: NitroCardPendingOp): Promise<void> {
  try {
    await saveLocalNitroCardPendingOp(op);
  } catch {
    // Non-fatal if local IndexedDB is temporarily locked
  }
}

async function getCallerSession(apiPath?: string): Promise<{ uid: string; idToken: string } | null> {
  const user = auth.currentUser;
  if (!user) return null;
  const skipTokenFetch =
    isBundledAndroidWebView() ||
    (Boolean(apiPath) &&
      (isNitroApiOriginMarkedStaticSpa(apiPath!) ||
        isNitroApiOriginTemporarilyUnreachable(apiPath!)));
  if (skipTokenFetch) {
    return { uid: user.uid, idToken: '' };
  }
  try {
    const idToken = await user.getIdToken();
    return { uid: user.uid, idToken };
  } catch {
    return { uid: user.uid, idToken: '' };
  }
}

async function getCallerIdToken(): Promise<{ uid: string; idToken: string } | null> {
  const user = auth.currentUser;
  if (!user) return null;
  const idToken = await user.getIdToken();
  return { uid: user.uid, idToken };
}

/**
 * Loads the customer's active 6-card round from the trusted server (safe public view only).
 * Falls back to read-only local IndexedDB cache when offline (never allowing unconfirmed reveals).
 */
export async function fetchActiveNitroCardRound(): Promise<ActiveRoundApiResponse> {
  const apiPath = '/api/nitro-cards/active-round';
  const caller = await getCallerSession(apiPath);
  if (!caller) {
    return {
      ok: false,
      round: null,
      remainingAttempts: 0,
      outOfAttempts: true,
      canCreateNewRound: false,
      messageAr: 'يرجى تسجيل الدخول أولاً لفتح بطائق نيترو.',
    };
  }

  if (!isBrowserOnline()) {
    const cached = await safeLoadLatestLocalRound(caller.uid);
    return {
      ok: true,
      hasActiveRound: Boolean(cached),
      round: cached,
      remainingAttempts: cached?.remainingAttempts ?? 0,
      outOfAttempts: cached ? cached.outOfAttempts : true,
      canCreateNewRound: false,
      offlineFallback: true,
      messageAr: 'أنت غير متصل بالإنترنت حالياً؛ يتم عرض آخر حالة مؤكدة محفوظة.',
    };
  }

  if (caller.idToken) {
    const apiResult = await tryFetchNitroJsonApi<ActiveRoundApiResponse>(
      apiPath,
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${caller.idToken}`,
        },
      }
    );
    if (
      apiResult.available &&
      (apiResult.ok ||
        (apiResult.status < 500 &&
          apiResult.status !== 404 &&
          apiResult.status !== 405))
    ) {
      const data = apiResult.data;
      if (data.ok && data.round) {
        await safeSaveLocalRound(data.round);
      }
      return data;
    }
  }

  try {
    const directData = await fetchActiveNitroCardRoundDirect();
    if (directData.ok && directData.round) {
      await safeSaveLocalRound(directData.round);
    }
    return directData;
  } catch {
    const cached = await safeLoadLatestLocalRound(caller.uid);
    return {
      ok: Boolean(cached),
      hasActiveRound: Boolean(cached),
      round: cached,
      remainingAttempts: cached?.remainingAttempts ?? 0,
      outOfAttempts: cached ? cached.outOfAttempts : true,
      canCreateNewRound: false,
      offlineFallback: true,
      messageAr: 'تعذر الاتصال بخادم بطائق نيترو حالياً.',
    };
  }
}

/**
 * Requests a new immutable 6-card round from the trusted server (or direct Firestore when
 * running on a static host such as Cloudflare Workers / Android WebView).
 * Refuses to fabricate rounds offline.
 */
export async function createNitroCardRound(): Promise<CreateRoundApiResponse> {
  const apiPath = '/api/nitro-cards/create-round';
  const caller = await getCallerSession(apiPath);
  if (!caller) {
    return {
      ok: false,
      messageAr: 'يرجى تسجيل الدخول أولاً لبدء جولة بطائق نيترو.',
    };
  }

  if (!isBrowserOnline()) {
    return {
      ok: false,
      errorCode: 'OFFLINE',
      messageAr: 'يتطلب إنشاء مجموعة جديدة من 6 بطائق نيترو اتصالاً بالإنترنت.',
    };
  }

  if (caller.idToken) {
    const apiResult = await tryFetchNitroJsonApi<CreateRoundApiResponse>(
      apiPath,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${caller.idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({}),
      }
    );
    if (
      apiResult.available &&
      (apiResult.ok ||
        (apiResult.status < 500 &&
          apiResult.status !== 404 &&
          apiResult.status !== 405))
    ) {
      const data = apiResult.data;
      if (data.ok && data.round) {
        await safeSaveLocalRound(data.round);
      }
      return data;
    }
  }

  try {
    const directData = await createNitroCardRoundDirect();
    if (directData.ok && directData.round) {
      await safeSaveLocalRound(directData.round);
    }
    return directData;
  } catch (err) {
    return {
      ok: false,
      errorCode: 'FIRESTORE_ERROR',
      messageAr:
        err instanceof Error && /[\u0600-\u06FF]/.test(err.message)
          ? err.message
          : 'تعذر إنشاء مجموعة بطائق جديدة حالياً. يرجى المحاولة مجدداً.',
    };
  }
}

/**
 * Reveals a single card inside the active 6-card round.
 * Offline guarantee: NEVER shows an unconfirmed win when disconnected;
 * instead persists an idempotent pending reveal request for safe reconciliation on reconnect.
 */
export async function revealNitroCard(params: {
  roundId: string;
  cardId: string;
  requestId?: string;
}): Promise<RevealCardApiResponse> {
  const apiPath = '/api/nitro-cards/reveal-card';
  const caller = await getCallerSession(apiPath);
  if (!caller) {
    return {
      ok: false,
      messageAr: 'يرجى تسجيل الدخول أولاً لكشط البطاقة.',
    };
  }

  const requestId =
    (params.requestId || '').trim() || `rev_${params.cardId}`;

  if (!isBrowserOnline()) {
    const queued = buildOfflineRevealPendingOp({
      uid: caller.uid,
      roundId: params.roundId,
      cardId: params.cardId,
      requestId,
      nowMillis: Date.now(),
    });
    await safeSaveLocalPendingOp(queued.pendingOp);
    return {
      ok: false,
      offlineQueued: true,
      attemptDeducted: false,
      messageAr: queued.messageAr,
    };
  }

  const persistConfirmedReveal = async (
    data: RevealCardApiResponse
  ): Promise<RevealCardApiResponse> => {
    try {
      if (data.cardRecord) {
        await saveLocalNitroCardRecord(data.cardRecord);
      }
      if (data.round) {
        await saveLocalNitroCardRound(data.round);
      }
      // Cache immediately delivered prize into local "جوائزي" store so customer sees it right away
      const rec = data.cardRecord;
      const deliveredPrizeId = rec?.prizeId;
      const deliveredPrizeCode = rec?.prizeCode;
      if (
        data.ok &&
        rec &&
        rec.outcome === 'WIN' &&
        typeof deliveredPrizeId === 'string' &&
        deliveredPrizeId.length > 0 &&
        typeof deliveredPrizeCode === 'string' &&
        deliveredPrizeCode.length > 0
      ) {
        await saveLocalUserMyPrize({
          prizeDeliveryId: rec.cardId,
          uid: rec.uid,
          cardId: rec.cardId,
          roundId: rec.roundId,
          prizeId: deliveredPrizeId,
          prizeProfile: rec.prizeProfile || 'جائزة نيترو',
          prizeCode: deliveredPrizeCode,
          maskedCode: rec.maskedPrizeCode || '••••',
          sourceGame: 'NITRO_CARDS',
          status: 'DELIVERED',
          awardedAtMillis: rec.revealedAtMillis || Date.now(),
          deliveredAtMillis: rec.revealedAtMillis || Date.now(),
          acknowledgedAtMillis: null,
          fulfilledFromBackorder: false,
        });
      }
      // Notify MT Admin via hybrid sync relay when a card wins without stock so Admin fulfills backorder
      if (data.ok && data.cardRecord?.isWinner && data.backorderCreated) {
        await enqueueSyncEvent('NITRO_CARD_WIN', data.backorderCreated);
      }
    } catch {
      // Never suppress a confirmed server reveal if local IndexedDB caching fails
    }
    return data;
  };

  if (caller.idToken) {
    const apiResult = await tryFetchNitroJsonApi<RevealCardApiResponse>(
      apiPath,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${caller.idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          roundId: params.roundId,
          cardId: params.cardId,
          requestId,
        }),
      }
    );
    if (
      apiResult.available &&
      (apiResult.ok ||
        (apiResult.status < 500 &&
          apiResult.status !== 404 &&
          apiResult.status !== 405))
    ) {
      return persistConfirmedReveal(apiResult.data);
    }
  }

  try {
    const directData = await revealNitroCardDirect({
      roundId: params.roundId,
      cardId: params.cardId,
      requestId,
    });
    return persistConfirmedReveal(directData);
  } catch (err) {
    if (!isFirestoreConnectivityError(err)) {
      const msg = err instanceof Error ? err.message : '';
      const isCipherMismatch =
        msg.includes('التحقق التشفيري') || msg.includes('توقيع حزمة');
      return {
        ok: false,
        offlineQueued: false,
        attemptDeducted: false,
        errorCode: isCipherMismatch ? 'ROUND_EXPIRED_RELOAD' : 'FIRESTORE_ERROR',
        messageAr: isCipherMismatch
          ? 'تم تحديث بيانات المجموعة — جاري تحميل مجموعة جديدة لك دون خسارة أي محاولة.'
          : mapNitroDirectFirestoreErrorAr({
              err,
              fallbackAr: 'تعذر حفظ نتيجة كشف البطاقة حالياً. يرجى إعادة المحاولة.',
              hasCurrentUser: Boolean(auth.currentUser),
              emailVerified: Boolean(auth.currentUser?.emailVerified),
            }),
      };
    }
    // Network dropped mid-flight: persist idempotent op so reconnect recovers result without double-deducting!
    const queued = buildOfflineRevealPendingOp({
      uid: caller.uid,
      roundId: params.roundId,
      cardId: params.cardId,
      requestId,
      nowMillis: Date.now(),
    });
    await safeSaveLocalPendingOp(queued.pendingOp);
    return {
      ok: false,
      offlineQueued: true,
      attemptDeducted: false,
      messageAr: NITRO_CARDS_OFFLINE_BLOCKED_MESSAGE_AR,
    };
  }
}

/**
 * Called upon network reconnect: fetches authoritative server round state,
 * marks already-committed reveals as CONFIRMED (zero double-deduction!),
 * and safely replays unsubmitted reveal intents with their original idempotent `requestId`.
 */
export async function reconcileAndFlushOfflineNitroCardOps(): Promise<{
  recoveredCount: number;
  replayedCount: number;
  latestRound: NitroScratchRoundPublicState | null;
}> {
  const user = auth.currentUser;
  if (!user || !isBrowserOnline()) {
    return { recoveredCount: 0, replayedCount: 0, latestRound: null };
  }

  let pendingOps: NitroCardPendingOp[] = [];
  try {
    pendingOps = await loadLocalNitroCardPendingOps(user.uid);
  } catch {
    pendingOps = [];
  }

  const hasActionableOps = pendingOps.some(
    (op) => op.status !== 'CONFIRMED' && op.status !== 'CONFLICT_RESOLVED'
  );
  if (!hasActionableOps) {
    return { recoveredCount: 0, replayedCount: 0, latestRound: null };
  }

  const activeRes = await fetchActiveNitroCardRound();

  const plan = reconcilePendingOpsWithServerRound({
    pendingOps,
    serverRound: activeRes.round,
  });

  for (const op of plan.alreadyConfirmedOps) {
    await saveLocalNitroCardPendingOp(op);
  }

  let latestRound = activeRes.round;
  let replayedCount = 0;

  for (const op of plan.opsToReplay) {
    if (op.kind === 'REVEAL_CARD' && op.roundId && op.cardId) {
      const replayRes = await revealNitroCard({
        roundId: op.roundId,
        cardId: op.cardId,
        requestId: op.requestId,
      });
      const nextOp: NitroCardPendingOp = {
        ...op,
        attemptsCount: op.attemptsCount + 1,
        status: replayRes.ok
          ? 'CONFIRMED'
          : replayRes.errorCode === 'CARD_ALREADY_REVEALED' ||
            replayRes.errorCode === 'NO_ATTEMPTS_REMAINING'
          ? 'CONFLICT_RESOLVED'
          : 'FAILED',
        lastErrorAr: replayRes.ok ? null : replayRes.messageAr,
      };
      await saveLocalNitroCardPendingOp(nextOp);
      if (replayRes.ok) {
        replayedCount += 1;
        if (replayRes.round) latestRound = replayRes.round;
      }
    }
  }

  return {
    recoveredCount: plan.alreadyConfirmedOps.length,
    replayedCount,
    latestRound,
  };
}

/**
 * Fetches the customer's «صندوق الهدايا» (Gift Box) by merging Firestore `user_my_prizes`
 * with locally stored deliveries, strictly isolated to `uid`.
 */
export async function loadCustomerMyPrizesMerged(
  uid: string
): Promise<UserMyPrizeRecord[]> {
  if (!uid) return [];
  const local = await loadLocalUserMyPrizes(uid);
  const collected: UserMyPrizeRecord[] = [...local];

  if (isBrowserOnline() && auth.currentUser?.uid === uid) {
    try {
      const q = query(
        collection(db, 'user_my_prizes'),
        where('uid', '==', uid),
        limit(150)
      );
      const snap = await getDocs(q);
      for (const docSnap of snap.docs) {
        const d = docSnap.data();
        const rec: UserMyPrizeRecord = {
          prizeDeliveryId: String(d.prize_delivery_id ?? docSnap.id),
          uid: String(d.uid ?? uid),
          cardId: String(d.card_id ?? docSnap.id),
          roundId: String(d.round_id ?? ''),
          prizeId: String(d.prize_id ?? ''),
          prizeProfile: String(d.prize_profile ?? 'هدية نيترو'),
          prizeCode: String(d.prize_code ?? ''),
          maskedCode: String(d.masked_code ?? '••••'),
          sourceGame:
            d.source_game === 'WHEEL'
              ? 'WHEEL'
              : d.source_game === 'MATCH_PREDICTIONS'
              ? 'MATCH_PREDICTIONS'
              : 'NITRO_CARDS',
          status:
            d.status === 'REDEEMED' || d.status === 'ACKNOWLEDGED'
              ? d.status
              : 'DELIVERED',
          awardedAtMillis: Number(d.awarded_at_millis ?? 0),
          deliveredAtMillis: Number(d.delivered_at_millis ?? 0),
          acknowledgedAtMillis:
            typeof d.acknowledged_at_millis === 'number'
              ? d.acknowledged_at_millis
              : null,
          fulfilledFromBackorder: Boolean(d.fulfilled_from_backorder),
          hiddenByCustomer: Boolean(d.hidden_by_customer),
          hiddenAtMillis:
            typeof d.hidden_at_millis === 'number' ? d.hidden_at_millis : null,
        };
        if (rec.prizeCode && rec.uid === uid) {
          collected.push(rec);
          await saveLocalUserMyPrize(rec);
        }
      }
    } catch {
      // Offline or rules fallback -> return local cache cleanly
    }
  }

  return dedupeCustomerGifts(collected, uid);
}

/**
 * Non-destructive soft delete from customer's «صندوق الهدايا» only:
 * hides the item from the customer's Gift Box UI across devices without cancelling
 * the original voucher code or removing it from Admin winner logs.
 */
export async function softDeleteCustomerGift(params: {
  uid: string;
  prizeDeliveryId: string;
}): Promise<{
  ok: boolean;
  prizes: UserMyPrizeRecord[];
  messageAr: string;
}> {
  const { uid, prizeDeliveryId } = params;
  const current = await loadLocalUserMyPrizes(uid);
  const res = softDeleteCustomerGiftInList({
    records: current,
    uid,
    prizeDeliveryId,
    nowMillis: Date.now(),
  });

  if (res.updatedRecord) {
    await saveLocalUserMyPrize(res.updatedRecord);
    if (isBrowserOnline() && auth.currentUser?.uid === uid) {
      try {
        await updateDoc(doc(db, 'user_my_prizes', prizeDeliveryId), {
          hidden_by_customer: true,
          hidden_at_millis: res.updatedRecord.hiddenAtMillis ?? Date.now(),
        });
      } catch {
        // Offline or non-cloud record (local-only): stays hidden locally
      }
    }
  }

  const merged = dedupeCustomerGifts(res.nextRecords, uid);
  return {
    ok: Boolean(res.updatedRecord),
    prizes: merged,
    messageAr: res.updatedRecord
      ? 'تم إخفاء الهدية من صندوق الهدايا في حسابك فقط.'
      : 'تعذر العثور على الهدية المطلوبة.',
  };
}

/**
 * Admin helper to push fulfilled backorder deliveries to Firestore via `/api/nitro-cards/fulfill-backorder`
 * so the customer immediately sees their prize code in «صندوق الهدايا» across all devices.
 */
export async function adminPublishFulfilledPrizeToCloud(
  delivery: UserMyPrizeRecord
): Promise<{ ok: boolean; messageAr: string }> {
  if (!auth.currentUser || !isBrowserOnline()) {
    return {
      ok: false,
      messageAr: 'تم الحفظ محلياً وسيتم التسليم السحابي عند توفر الاتصال.',
    };
  }
  if (isBundledAndroidWebView()) {
    return adminPublishFulfilledPrizeToCloudDirect(delivery);
  }
  const caller = await getCallerIdToken();
  if (!caller) {
    return {
      ok: false,
      messageAr: 'تم الحفظ محلياً وسيتم التسليم السحابي عند توفر الاتصال.',
    };
  }
  const apiResult = await tryFetchNitroJsonApi<{ ok: boolean; messageAr: string }>(
    '/api/nitro-cards/fulfill-backorder',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${caller.idToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        cardId: delivery.cardId,
        winnerUid: delivery.uid,
        roundId: delivery.roundId,
        prizeId: delivery.prizeId,
        prizeProfile: delivery.prizeProfile,
        prizeCode: delivery.prizeCode,
        maskedCode: delivery.maskedCode,
        fulfilledFromBackorder: delivery.fulfilledFromBackorder,
      }),
    }
  );
  if (apiResult.available) {
    return apiResult.data;
  }
  return adminPublishFulfilledPrizeToCloudDirect(delivery);
}

/**
 * Runs local FIFO restock fulfillment AND publishes each fulfilled delivery to Firestore `/user_my_prizes`.
 */
export async function fulfillBackordersAndPublishToCloud() {
  const result = await autoFulfillLocalBackordersAfterRestock();
  if (result.fulfilled.length > 0) {
    await Promise.allSettled(
      result.fulfilled.map((item) => adminPublishFulfilledPrizeToCloud(item.delivery))
    );
  }
  return result;
}

/**
 * Loads Admin overview stats & recent participations for «بطائق نيترو» from Firestore + IndexedDB.
 */
export async function fetchAdminNitroGameStats(): Promise<NitroGameStatsSummary> {
  const [localRecords, localBackorders] = await Promise.all([
    loadLocalNitroCardRecords(),
    loadLocalPrizeBackorders(),
  ]);

  const byCardId = new Map<string, NitroScratchCardRecord>();
  for (const r of localRecords) {
    byCardId.set(r.cardId, r);
  }

  let totalRounds = 0;
  let pendingBackorders = localBackorders.filter(
    (b) => b.status === 'PENDING_STOCK'
  ).length;

  if (isBrowserOnline() && auth.currentUser) {
    try {
      const [roundsSnap, recordsSnap, backordersSnap] = await Promise.all([
        getDocs(query(collection(db, 'nitro_card_rounds'), limit(500))),
        getDocs(
          query(
            collection(db, 'nitro_card_records'),
            orderBy('revealed_at_millis', 'desc'),
            limit(120)
          )
        ),
        getDocs(
          query(
            collection(db, 'nitro_prize_backorders'),
            where('status', '==', 'PENDING_STOCK'),
            limit(100)
          )
        ),
      ]);

      totalRounds = roundsSnap.size;
      pendingBackorders = Math.max(pendingBackorders, backordersSnap.size);

      for (const docSnap of recordsSnap.docs) {
        const d = docSnap.data();
        const cardId = String(d.card_id ?? docSnap.id);
        const rawOutcome = String(d.outcome ?? 'LOSS');
        const rec: NitroScratchCardRecord = {
          cardId,
          cardIndex: Number(d.card_index ?? 0),
          roundId: String(d.round_id ?? ''),
          uid: String(d.uid ?? ''),
          createdAtMillis: Number(d.created_at_millis ?? 0),
          revealedAtMillis: Number(d.revealed_at_millis ?? 0),
          outcome:
            rawOutcome === 'WIN' || rawOutcome === 'PENDING_STOCK'
              ? rawOutcome
              : 'LOSS',
          isWinner: Boolean(d.is_winner),
          prizeId: typeof d.prize_id === 'string' ? d.prize_id : null,
          prizeProfile: typeof d.prize_profile === 'string' ? d.prize_profile : null,
          prizeCode: typeof d.prize_code === 'string' ? d.prize_code : null,
          maskedPrizeCode:
            typeof d.masked_prize_code === 'string' ? d.masked_prize_code : null,
          attemptConsumed: Boolean(d.attempt_consumed),
          revealRequestId: String(d.reveal_request_id ?? ''),
          statusMessageAr: String(d.status_message_ar ?? ''),
        };
        byCardId.set(cardId, rec);
      }
    } catch {
      // Fallback gracefully to local records when offline
    }
  }

  const allRecords = Array.from(byCardId.values()).sort(
    (a, b) => b.revealedAtMillis - a.revealedAtMillis
  );
  if (totalRounds === 0 && allRecords.length > 0) {
    totalRounds = new Set(allRecords.map((r) => r.roundId)).size;
  }

  const totalWins = allRecords.filter((r) => r.isWinner).length;
  const totalLosses = allRecords.filter((r) => !r.isWinner).length;

  return {
    totalRounds,
    totalRevealedCards: allRecords.length,
    totalWins,
    totalLosses,
    pendingBackorders,
    recentParticipations: allRecords.slice(0, 40),
  };
}
