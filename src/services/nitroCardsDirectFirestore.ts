import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  where,
} from 'firebase/firestore';
import type {
  CardFirstLoginGrantResult,
  CardTierAttemptsRule,
  NitroPrizeBackorderRecord,
  NitroScratchCardOutcome,
  NitroScratchCardRecord,
  NitroScratchRoundPublicState,
  NitroSealedCardOutcome,
  UserMyPrizeRecord,
  WheelGovernanceConfig,
  WheelOddsMode,
  WheelPrizeOddsRule,
} from '../types/nitroFeatures';
import { maskVoucherForAdRecord } from '../utils/adSystemLogic';
import {
  buildAdminStockOutAlertMessageAr,
  buildPublicRoundState,
  createSixCardBatch,
  NITRO_CARDS_LOSS_MESSAGE_AR,
  NITRO_CARDS_OUT_OF_ATTEMPTS_MESSAGE_AR,
  NITRO_CARDS_OUT_OF_STOCK_CUSTOMER_MESSAGE_AR,
  NITRO_CARDS_PER_ROUND,
  NITRO_CARDS_WIN_MESSAGE_AR,
  type InternalNitroCardRound,
} from '../utils/nitroCardsEngine';
import {
  csprngBasisPointWebCrypto,
  randomHexBytes,
  sealCardOutcomesWebCrypto,
  sha256Hex16WebCrypto,
  unsealCardOutcomesWebCrypto,
} from '../utils/nitroCardsCrypto';
import {
  clampRevealThresholdPercent,
  DEFAULT_PRIZE_PROFILE_LABEL,
  filterOutSpeedProfileCardTiers,
  matchCardTierBySessionUsage,
  validateWheelGovernanceConfig,
} from '../utils/wheelControlLogic';
import {
  buildNitroUserAttemptDecrementPatch,
  extractFirestoreErrorCode,
  isNitroFirestoreConnectivityError,
  isNitroFirestoreContentionError,
  isNitroSafeDocId,
  isValidGamePrizePoolCandidateData,
  mapNitroDirectFirestoreErrorAr,
  sanitizeNitroRevealRequestId,
} from '../utils/nitroDirectErrorLogic';
import { auth, db, firebaseConfig } from './firebaseClient';

function isSafeDocId(id: string): boolean {
  return isNitroSafeDocId(id);
}

function parseJsonStringArray(raw: unknown): string[] {
  if (typeof raw !== 'string' || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === 'string' && x.length > 0)
      : [];
  } catch {
    return [];
  }
}

export function isFirestoreConnectivityError(err: unknown): boolean {
  return isNitroFirestoreConnectivityError(err);
}

function isCipherMismatchError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return (
    msg.includes('التحقق التشفيري') ||
    msg.includes('توقيع حزمة') ||
    msg.includes('غير صالحة أو تالفة') ||
    msg.includes('عدد البطاقات المختومة')
  );
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function retryWithFreshTokenOnPermissionDenied<T>(
  op: () => Promise<T>
): Promise<T> {
  let tokenRefreshed = false;
  let contentionRetries = 0;

  while (true) {
    try {
      return await op();
    } catch (err) {
      const code = extractFirestoreErrorCode(err);
      if (
        (code === 'permission-denied' || code === 'unauthenticated') &&
        !tokenRefreshed &&
        auth.currentUser
      ) {
        tokenRefreshed = true;
        try {
          await auth.currentUser.reload().catch(() => undefined);
          await auth.currentUser.getIdToken(true);
        } catch {
          throw err;
        }
        continue;
      }
      if (isNitroFirestoreContentionError(err) && contentionRetries < 2) {
        contentionRetries += 1;
        await sleepMs(180 * contentionRetries + Math.floor(Math.random() * 80));
        continue;
      }
      throw err;
    }
  }
}

function mapDirectFirestoreErrorAr(err: unknown, fallbackAr: string): string {
  return mapNitroDirectFirestoreErrorAr({
    err,
    fallbackAr,
    hasCurrentUser: Boolean(auth.currentUser),
    emailVerified: Boolean(auth.currentUser?.emailVerified),
  });
}

function parseGovernanceDoc(
  data: Record<string, unknown> | undefined
): WheelGovernanceConfig | null {
  if (!data) return null;
  try {
    const rawJson = typeof data.config_json === 'string' ? data.config_json : '';
    if (!rawJson) return null;
    const parsed = JSON.parse(rawJson) as WheelGovernanceConfig;
    const validation = validateWheelGovernanceConfig(parsed);
    if (!validation.valid) return null;
    return parsed;
  } catch {
    return null;
  }
}

function parseCardGrantGovernanceDoc(
  data: Record<string, unknown> | undefined
): WheelGovernanceConfig | null {
  if (!data) return null;
  try {
    const rawJson = typeof data.config_json === 'string' ? data.config_json : '';
    if (!rawJson) return null;
    const parsed = JSON.parse(rawJson) as Partial<WheelGovernanceConfig>;
    return {
      gameEnabled: typeof parsed.gameEnabled === 'boolean' ? parsed.gameEnabled : true,
      revealThresholdPercent:
        typeof parsed.revealThresholdPercent === 'number'
          ? parsed.revealThresholdPercent
          : 55,
      cardTierRules: Array.isArray(parsed.cardTierRules)
        ? filterOutSpeedProfileCardTiers(parsed.cardTierRules as CardTierAttemptsRule[])
        : [],
      oddsMode: parsed.oddsMode === 'UNIFIED' ? 'UNIFIED' : ('CUSTOM' as WheelOddsMode),
      unifiedRatePercent:
        typeof parsed.unifiedRatePercent === 'number' ? parsed.unifiedRatePercent : 25,
      selectedPrizeTierIds: Array.isArray(parsed.selectedPrizeTierIds)
        ? parsed.selectedPrizeTierIds.map(String)
        : [],
      prizeOddsRules: Array.isArray(parsed.prizeOddsRules)
        ? (parsed.prizeOddsRules as WheelPrizeOddsRule[])
        : [],
      updatedByUid: String(data.updated_by_uid ?? parsed.updatedByUid ?? ''),
      updatedAtMillis: Number(parsed.updatedAtMillis ?? Date.now()),
    };
  } catch {
    return null;
  }
}

function decodeCardRecordDoc(data: Record<string, unknown>): NitroScratchCardRecord {
  const rawOutcome = String(data.outcome ?? 'LOSS');
  const outcome: NitroScratchCardOutcome =
    rawOutcome === 'WIN' || rawOutcome === 'PENDING_STOCK' ? rawOutcome : 'LOSS';
  return {
    cardId: String(data.card_id ?? ''),
    cardIndex: Number(data.card_index ?? 0),
    roundId: String(data.round_id ?? ''),
    uid: String(data.uid ?? ''),
    createdAtMillis: Number(data.created_at_millis ?? 0),
    revealedAtMillis: Number(data.revealed_at_millis ?? 0),
    outcome,
    isWinner: Boolean(data.is_winner),
    prizeId: typeof data.prize_id === 'string' && data.prize_id ? data.prize_id : null,
    prizeProfile:
      typeof data.prize_profile === 'string' && data.prize_profile
        ? data.prize_profile
        : null,
    prizeCode:
      typeof data.prize_code === 'string' && data.prize_code ? data.prize_code : null,
    maskedPrizeCode:
      typeof data.masked_prize_code === 'string' && data.masked_prize_code
        ? data.masked_prize_code
        : null,
    attemptConsumed: Boolean(data.attempt_consumed),
    revealRequestId: String(data.reveal_request_id ?? ''),
    statusMessageAr: String(
      data.status_message_ar ??
        (outcome === 'WIN'
          ? NITRO_CARDS_WIN_MESSAGE_AR
          : outcome === 'PENDING_STOCK'
          ? NITRO_CARDS_OUT_OF_STOCK_CUSTOMER_MESSAGE_AR
          : NITRO_CARDS_LOSS_MESSAGE_AR)
    ),
  };
}

async function loadDirectGovernance(): Promise<WheelGovernanceConfig | null> {
  try {
    const snap = await getDoc(doc(db, 'app_settings', 'wheel_governance'));
    if (!snap.exists()) return null;
    return parseGovernanceDoc(snap.data() as Record<string, unknown>);
  } catch {
    return null;
  }
}

async function loadRevealedRecordsByIds(
  uid: string,
  cardIds: ReadonlyArray<string>
): Promise<Record<string, NitroScratchCardRecord>> {
  const revealedByCardId: Record<string, NitroScratchCardRecord> = {};
  await Promise.all(
    cardIds.map(async (cid) => {
      if (!isSafeDocId(cid)) return;
      try {
        const recSnap = await getDoc(doc(db, 'nitro_card_records', cid));
        if (recSnap.exists()) {
          const data = recSnap.data() as Record<string, unknown>;
          if (String(data.uid ?? '') === uid) {
            revealedByCardId[cid] = decodeCardRecordDoc(data);
          }
        }
      } catch {
        // Ignore single-card transient read error
      }
    })
  );
  return revealedByCardId;
}

async function hydrateDirectRound(params: {
  uid: string;
  roundId: string;
}): Promise<InternalNitroCardRound | null> {
  const roundDocId = `${params.uid}_${params.roundId}`;
  const roundSnap = await getDoc(doc(db, 'nitro_card_rounds', roundDocId));
  if (!roundSnap.exists()) return null;

  const data = roundSnap.data() as Record<string, unknown>;
  if (String(data.uid ?? '') !== params.uid) {
    throw new Error('هذه الجولة لا تنتمي لحساب العميل الحالي.');
  }

  const sealedCipher = String(data.sealed_outcomes_cipher ?? '');
  const sealedCards = await unsealCardOutcomesWebCrypto({
    uid: params.uid,
    roundId: params.roundId,
    projectId: firebaseConfig.projectId,
    sealedCipher,
  });

  const revealedCardIds = parseJsonStringArray(data.revealed_card_ids_json);
  const revealedByCardId = await loadRevealedRecordsByIds(
    params.uid,
    revealedCardIds
  );

  const createdAtMillis = Number(data.created_at_millis ?? Date.now());
  const completedAtMillis =
    typeof data.completed_at_millis === 'number' ? data.completed_at_millis : null;
  const allRevealed = Object.keys(revealedByCardId).length >= NITRO_CARDS_PER_ROUND;

  return {
    roundId: params.roundId,
    uid: params.uid,
    status: allRevealed || data.status === 'COMPLETED' ? 'COMPLETED' : 'ACTIVE',
    createdAtMillis,
    completedAtMillis,
    sealedCards,
    revealedByCardId,
  };
}

export async function fetchActiveNitroCardRoundDirect(): Promise<{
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
}> {
  const user = auth.currentUser;
  if (!user) {
    return {
      ok: false,
      round: null,
      remainingAttempts: 0,
      outOfAttempts: true,
      canCreateNewRound: false,
      messageAr: 'يرجى تسجيل الدخول أولاً لفتح بطائق نيترو.',
    };
  }
  if (!user.emailVerified) {
    return {
      ok: false,
      round: null,
      remainingAttempts: 0,
      outOfAttempts: true,
      canCreateNewRound: false,
      messageAr: 'يجب تأكيد البريد الإلكتروني لحسابك أولاً للمشاركة في بطائق نيترو.',
    };
  }

  const [userSnap, governance] = await retryWithFreshTokenOnPermissionDenied(
    () =>
      Promise.all([
        getDoc(doc(db, 'users', user.uid)),
        loadDirectGovernance(),
      ])
  );

  if (!userSnap.exists()) {
    return {
      ok: false,
      round: null,
      remainingAttempts: 0,
      outOfAttempts: true,
      canCreateNewRound: false,
      messageAr: 'حساب المشترك غير مسجل في قاعدة البيانات بعد.',
    };
  }

  const userData = userSnap.data() as Record<string, unknown>;
  const gameEnabled = governance ? governance.gameEnabled !== false : true;
  const revealThresholdPercent = clampRevealThresholdPercent(
    governance?.revealThresholdPercent
  );
  const remainingAttempts =
    typeof userData.remaining_game_attempts === 'number'
      ? Math.max(0, Math.floor(userData.remaining_game_attempts))
      : 3;
  const activeRoundId =
    typeof userData.active_nitro_round_id === 'string'
      ? userData.active_nitro_round_id.trim()
      : '';

  if (!activeRoundId || !isSafeDocId(activeRoundId)) {
    return {
      ok: true,
      hasActiveRound: false,
      round: null,
      remainingAttempts,
      outOfAttempts: remainingAttempts <= 0,
      canCreateNewRound: gameEnabled && remainingAttempts >= 1,
      gameEnabled,
      revealThresholdPercent,
    };
  }

  try {
    const internalRound = await hydrateDirectRound({
      uid: user.uid,
      roundId: activeRoundId,
    });
    if (!internalRound) {
      return {
        ok: true,
        hasActiveRound: false,
        round: null,
        remainingAttempts,
        outOfAttempts: remainingAttempts <= 0,
        canCreateNewRound: gameEnabled && remainingAttempts >= 1,
        gameEnabled,
        revealThresholdPercent,
      };
    }

    const publicState: NitroScratchRoundPublicState = {
      ...buildPublicRoundState({
        round: internalRound,
        remainingAttempts,
      }),
      gameEnabled,
      revealThresholdPercent,
    };
    return {
      ok: true,
      hasActiveRound: true,
      round: publicState,
      remainingAttempts,
      outOfAttempts: publicState.outOfAttempts,
      canCreateNewRound: gameEnabled && publicState.canLoadMore,
      gameEnabled,
      revealThresholdPercent,
    };
  } catch {
    // Round was previously sealed under a different backend signing key or unreadable:
    // Allow customer to cleanly generate a fresh 6-card batch without losing attempts.
    return {
      ok: true,
      hasActiveRound: false,
      round: null,
      remainingAttempts,
      outOfAttempts: remainingAttempts <= 0,
      canCreateNewRound: gameEnabled && remainingAttempts >= 1,
      gameEnabled,
      revealThresholdPercent,
    };
  }
}

export async function createNitroCardRoundDirect(): Promise<{
  ok: boolean;
  reusedActiveRound?: boolean;
  round?: NitroScratchRoundPublicState;
  remainingAttempts?: number;
  outOfAttempts?: boolean;
  gameEnabled?: boolean;
  revealThresholdPercent?: number;
  errorCode?: string;
  messageAr: string;
}> {
  const user = auth.currentUser;
  if (!user) {
    return {
      ok: false,
      messageAr: 'يرجى تسجيل الدخول أولاً لبدء جولة بطائق نيترو.',
    };
  }
  if (!user.emailVerified) {
    return {
      ok: false,
      errorCode: 'EMAIL_NOT_VERIFIED',
      messageAr: 'يجب تأكيد البريد الإلكتروني لحسابك أولاً للمشاركة في بطائق نيترو.',
    };
  }

  const governance = await loadDirectGovernance();
  const gameEnabled = governance ? governance.gameEnabled !== false : true;
  const revealThresholdPercent = clampRevealThresholdPercent(
    governance?.revealThresholdPercent
  );

  if (!gameEnabled) {
    return {
      ok: false,
      errorCode: 'GAME_DISABLED',
      gameEnabled: false,
      revealThresholdPercent,
      messageAr: 'لعبة بطائق نيترو متوقفة مؤقتاً من قبل الإدارة العليا.',
    };
  }

  type TxResult =
    | {
        kind: 'ERROR';
        errorCode?: string;
        remainingAttempts?: number;
        outOfAttempts?: boolean;
        messageAr: string;
      }
    | {
        kind: 'REUSED';
        roundId: string;
        createdAtMillis: number;
        completedAtMillis: number | null;
        sealedCards: NitroSealedCardOutcome[];
        revealedCardIds: string[];
        remainingAttempts: number;
      }
    | {
        kind: 'CREATED';
        batch: InternalNitroCardRound;
        remainingAttempts: number;
      };

  try {
    const txRes = await retryWithFreshTokenOnPermissionDenied(() =>
      runTransaction<TxResult>(db, async (tx) => {
      const userRef = doc(db, 'users', user.uid);
      const userSnap = await tx.get(userRef);
      if (!userSnap.exists()) {
        return {
          kind: 'ERROR',
          messageAr: 'حساب المشترك غير مسجل بعد.',
        };
      }

      const userData = userSnap.data() as Record<string, unknown>;
      if (userData.is_deleted === true) {
        return {
          kind: 'ERROR',
          messageAr: 'حساب المشترك غير متاح حالياً.',
        };
      }

      const remainingAttempts =
        typeof userData.remaining_game_attempts === 'number'
          ? Math.max(0, Math.floor(userData.remaining_game_attempts))
          : 3;
      const activeRoundId =
        typeof userData.active_nitro_round_id === 'string'
          ? userData.active_nitro_round_id.trim()
          : '';

      // Prevent skipping or rerolling an unfinished 6-card batch!
      if (activeRoundId && isSafeDocId(activeRoundId)) {
        const existingRoundRef = doc(
          db,
          'nitro_card_rounds',
          `${user.uid}_${activeRoundId}`
        );
        const existingRoundSnap = await tx.get(existingRoundRef);
        if (existingRoundSnap.exists()) {
          const existingData = existingRoundSnap.data() as Record<string, unknown>;
          const revealedCardIds = parseJsonStringArray(
            existingData.revealed_card_ids_json
          );
          const isCompleted =
            existingData.status === 'COMPLETED' ||
            revealedCardIds.length >= NITRO_CARDS_PER_ROUND;
          if (!isCompleted && String(existingData.uid ?? '') === user.uid) {
            try {
              const sealedCards = await unsealCardOutcomesWebCrypto({
                uid: user.uid,
                roundId: activeRoundId,
                projectId: firebaseConfig.projectId,
                sealedCipher: String(existingData.sealed_outcomes_cipher ?? ''),
              });
              return {
                kind: 'REUSED',
                roundId: activeRoundId,
                createdAtMillis: Number(existingData.created_at_millis ?? Date.now()),
                completedAtMillis:
                  typeof existingData.completed_at_millis === 'number'
                    ? existingData.completed_at_millis
                    : null,
                sealedCards,
                revealedCardIds,
                remainingAttempts,
              };
            } catch {
              // Unreadable legacy cipher -> proceed to generate a fresh batch
            }
          }
        }
      }

      if (remainingAttempts < 1) {
        return {
          kind: 'ERROR',
          errorCode: 'NO_ATTEMPTS',
          remainingAttempts: 0,
          outOfAttempts: true,
          messageAr: NITRO_CARDS_OUT_OF_ATTEMPTS_MESSAGE_AR,
        };
      }

      const nowMillis = Math.max(1, Math.floor(Date.now()));
      const roundId = `rnd_${nowMillis.toString(36)}_${randomHexBytes(4)}`;
      const roundDocId = `${user.uid}_${roundId}`;

      const batch = createSixCardBatch({
        uid: user.uid,
        roundId,
        governance,
        nowMillis,
        nextRandomBasisPoints: csprngBasisPointWebCrypto,
        createCardId: (rId, idx) => `nc_${rId}_${idx}_${randomHexBytes(4)}`,
      });

      const sealedCipher = await sealCardOutcomesWebCrypto({
        uid: user.uid,
        roundId,
        projectId: firebaseConfig.projectId,
        sealedCards: batch.sealedCards,
      });

      const cardIdsJson = JSON.stringify(batch.sealedCards.map((c) => c.cardId));

      tx.set(doc(db, 'nitro_card_rounds', roundDocId), {
        round_id: roundId,
        uid: user.uid,
        status: 'ACTIVE',
        total_cards: NITRO_CARDS_PER_ROUND,
        revealed_count: 0,
        card_ids_json: cardIdsJson,
        revealed_card_ids_json: '[]',
        sealed_outcomes_cipher: sealedCipher,
        created_at_millis: nowMillis,
        completed_at_millis: null,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });

      tx.update(userRef, {
        active_nitro_round_id: roundId,
        updated_at: serverTimestamp(),
      });

      return {
        kind: 'CREATED',
        batch,
        remainingAttempts,
      };
    })
    );

    if (txRes.kind === 'ERROR') {
      return {
        ok: false,
        errorCode: txRes.errorCode,
        remainingAttempts: txRes.remainingAttempts,
        outOfAttempts: txRes.outOfAttempts,
        gameEnabled,
        revealThresholdPercent,
        messageAr: txRes.messageAr,
      };
    }

    if (txRes.kind === 'REUSED') {
      const revealedByCardId = await loadRevealedRecordsByIds(
        user.uid,
        txRes.revealedCardIds
      );
      const internalRound: InternalNitroCardRound = {
        roundId: txRes.roundId,
        uid: user.uid,
        status:
          Object.keys(revealedByCardId).length >= NITRO_CARDS_PER_ROUND
            ? 'COMPLETED'
            : 'ACTIVE',
        createdAtMillis: txRes.createdAtMillis,
        completedAtMillis: txRes.completedAtMillis,
        sealedCards: txRes.sealedCards,
        revealedByCardId,
      };
      const publicState: NitroScratchRoundPublicState = {
        ...buildPublicRoundState({
          round: internalRound,
          remainingAttempts: txRes.remainingAttempts,
        }),
        gameEnabled,
        revealThresholdPercent,
      };
      return {
        ok: true,
        reusedActiveRound: true,
        round: publicState,
        remainingAttempts: txRes.remainingAttempts,
        gameEnabled,
        revealThresholdPercent,
        messageAr: 'تمت استعادة مجموعتك النشطة الحالية من 6 بطائق نيترو.',
      };
    }

    const publicState: NitroScratchRoundPublicState = {
      ...buildPublicRoundState({
        round: txRes.batch,
        remainingAttempts: txRes.remainingAttempts,
      }),
      gameEnabled,
      revealThresholdPercent,
    };

    return {
      ok: true,
      reusedActiveRound: false,
      round: publicState,
      remainingAttempts: txRes.remainingAttempts,
      gameEnabled,
      revealThresholdPercent,
      messageAr: 'تم تجهيز مجموعة جديدة من 6 بطائق نيترو بنجاح.',
    };
  } catch (err) {
    return {
      ok: false,
      errorCode: isFirestoreConnectivityError(err)
        ? 'NETWORK_ERROR'
        : 'FIRESTORE_ERROR',
      messageAr: mapDirectFirestoreErrorAr(
        err,
        'تعذر إنشاء مجموعة بطائق نيترو بسبب انقطاع الاتصال بالخادم.'
      ),
    };
  }
}

export async function revealNitroCardDirect(params: {
  roundId: string;
  cardId: string;
  requestId: string;
}): Promise<{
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
  messageAr: string;
}> {
  const user = auth.currentUser;
  if (!user) {
    return {
      ok: false,
      messageAr: 'يرجى تسجيل الدخول أولاً لكشط البطاقة.',
    };
  }
  if (!user.emailVerified) {
    return {
      ok: false,
      errorCode: 'EMAIL_NOT_VERIFIED',
      attemptDeducted: false,
      messageAr: 'يجب تأكيد البريد الإلكتروني لحسابك أولاً للمشاركة في بطائق نيترو.',
    };
  }

  const roundId = params.roundId.trim();
  const cardId = params.cardId.trim();
  const requestId = sanitizeNitroRevealRequestId(params.requestId, cardId);

  if (!isSafeDocId(roundId) || !isSafeDocId(cardId) || !isSafeDocId(requestId)) {
    return {
      ok: false,
      attemptDeducted: false,
      messageAr: 'معرف الجولة أو البطاقة غير صالح.',
    };
  }

  const governance = await loadDirectGovernance();
  const gameEnabled = governance ? governance.gameEnabled !== false : true;
  const revealThresholdPercent = clampRevealThresholdPercent(
    governance?.revealThresholdPercent
  );

  if (!gameEnabled) {
    return {
      ok: false,
      errorCode: 'GAME_DISABLED',
      attemptDeducted: false,
      gameEnabled: false,
      revealThresholdPercent,
      messageAr: 'لعبة بطائق نيترو متوقفة مؤقتاً من قبل الإدارة العليا.',
    };
  }

  type RevealTxResult =
    | {
        kind: 'ERROR';
        errorCode?: string;
        remainingAttempts?: number;
        cardRecord?: NitroScratchCardRecord;
        messageAr: string;
      }
    | {
        kind: 'IDEMPOTENT_REPLAY';
        cardRecord: NitroScratchCardRecord;
        remainingAttempts: number;
      }
    | {
        kind: 'RETRY_PRIZE_CANDIDATES';
        preferredProfile: string;
      }
    | {
        kind: 'REVEALED';
        cardRecord: NitroScratchCardRecord;
        backorderCreated: NitroPrizeBackorderRecord | null;
        sealedCards: NitroSealedCardOutcome[];
        createdAtMillis: number;
        completedAtMillis: number | null;
        isNowCompleted: boolean;
        revealedCardIds: string[];
        remainingAttempts: number;
      };

  const fetchAvailableGamePrizeCandidateIds = async (
    preferredProfile: string | null
  ): Promise<string[]> => {
    try {
      const poolSnap = await getDocs(
        query(
          collection(db, 'game_prize_pool'),
          where('status', '==', 'AVAILABLE'),
          limit(5)
        )
      );
      const normalizedPref = (preferredProfile || '').trim().toLowerCase();
      const rows = poolSnap.docs
        .map((d) => {
          const raw = d.data() as Record<string, unknown>;
          const code = typeof raw.code === 'string' ? raw.code.trim() : '';
          const profile =
            typeof raw.prize_profile === 'string'
              ? raw.prize_profile.trim()
              : '';
          const createdAtMillis =
            typeof raw.created_at_millis === 'number' &&
            Number.isFinite(raw.created_at_millis)
              ? raw.created_at_millis
              : Number.MAX_SAFE_INTEGER;
          return {
            id: d.id,
            code,
            profile,
            createdAtMillis,
            isValidCandidate: isValidGamePrizePoolCandidateData(d.id, raw),
            matchesProfile:
              normalizedPref.length > 0 &&
              profile.toLowerCase() === normalizedPref,
          };
        })
        .filter((row) => row.isValidCandidate)
        .sort((a, b) => {
          if (a.matchesProfile !== b.matchesProfile) {
            return a.matchesProfile ? -1 : 1;
          }
          return a.createdAtMillis - b.createdAtMillis;
        });
      return rows.map((r) => r.id);
    } catch (poolErr) {
      if (isFirestoreConnectivityError(poolErr)) {
        throw poolErr;
      }
      const poolErrCode = extractFirestoreErrorCode(poolErr);
      console.warn(
        '[NITRO] Could not pre-fetch game_prize_pool candidates:',
        poolErrCode || poolErr
      );
      return [];
    }
  };

  let txRes: RevealTxResult = {
    kind: 'ERROR',
    messageAr: 'تعذر حفظ نتيجة كشف البطاقة حالياً. يرجى إعادة المحاولة.',
  };
  let candidatePrizeIds: string[] = [];
  let hasFetchedCandidates = false;
  let poolExhausted = false;
  const MAX_PRIZE_CLAIM_ROUNDS = 3;

  try {
    for (
      let claimAttempt = 0;
      claimAttempt < MAX_PRIZE_CLAIM_ROUNDS;
      claimAttempt += 1
    ) {
      const currentCandidates = candidatePrizeIds.slice(0, 5);
      const canFallbackToBackorder =
        poolExhausted || claimAttempt >= MAX_PRIZE_CLAIM_ROUNDS - 1;

      try {
        txRes = await retryWithFreshTokenOnPermissionDenied(() =>
          runTransaction<RevealTxResult>(db, async (tx) => {
    const recRef = doc(db, 'nitro_card_records', cardId);
    const userRef = doc(db, 'users', user.uid);
    const roundDocId = `${user.uid}_${roundId}`;
    const roundRef = doc(db, 'nitro_card_rounds', roundDocId);

    const [existingRecSnap, userSnap, roundSnap] = await Promise.all([
      tx.get(recRef),
      tx.get(userRef),
      tx.get(roundRef),
    ]);

    if (existingRecSnap.exists()) {
      const existingRec = decodeCardRecordDoc(
        existingRecSnap.data() as Record<string, unknown>
      );
      if (existingRec.uid !== user.uid) {
        return {
          kind: 'ERROR',
          messageAr: 'هذه البطاقة لا تنتمي لحساب العميل الحالي.',
        };
      }
      const existingUserAttempts = userSnap.exists()
        ? (userSnap.data() as Record<string, unknown>).remaining_game_attempts
        : 0;
      const currentAttempts = userSnap.exists()
        ? typeof existingUserAttempts === 'number'
          ? Math.max(0, Math.floor(existingUserAttempts))
          : 3
        : 0;
      if (existingRec.revealRequestId === requestId) {
        return {
          kind: 'IDEMPOTENT_REPLAY',
          cardRecord: existingRec,
          remainingAttempts: currentAttempts,
        };
      }
      return {
        kind: 'ERROR',
        errorCode: 'CARD_ALREADY_REVEALED',
        cardRecord: existingRec,
        remainingAttempts: currentAttempts,
        messageAr: 'تم كشف هذه البطاقة مسبقاً ولا يمكن إعادة كشفها.',
      };
    }

    if (!userSnap.exists()) {
      return {
        kind: 'ERROR',
        messageAr: 'حساب المشترك غير موجود.',
      };
    }
    if (!roundSnap.exists()) {
      return {
        kind: 'ERROR',
        errorCode: 'ROUND_EXPIRED_RELOAD',
        messageAr: 'الجولة المطلوبة لم تعد موجودة — جاري تحديث البطاقات.',
      };
    }

    const userData = userSnap.data() as Record<string, unknown>;
    const roundData = roundSnap.data() as Record<string, unknown>;

    if (String(roundData.uid ?? '') !== user.uid) {
      return {
        kind: 'ERROR',
        messageAr: 'هذه الجولة لا تنتمي لحساب العميل الحالي.',
      };
    }

    const currentAttempts =
      typeof userData.remaining_game_attempts === 'number'
        ? Math.max(0, Math.floor(userData.remaining_game_attempts))
        : 3;
    if (currentAttempts < 1) {
      return {
        kind: 'ERROR',
        errorCode: 'NO_ATTEMPTS_REMAINING',
        remainingAttempts: 0,
        messageAr: NITRO_CARDS_OUT_OF_ATTEMPTS_MESSAGE_AR,
      };
    }

    let sealedCards: NitroSealedCardOutcome[];
    try {
      sealedCards = await unsealCardOutcomesWebCrypto({
        uid: user.uid,
        roundId,
        projectId: firebaseConfig.projectId,
        sealedCipher: String(roundData.sealed_outcomes_cipher ?? ''),
      });
    } catch (cipherErr) {
      if (isCipherMismatchError(cipherErr)) {
        return {
          kind: 'ERROR',
          errorCode: 'ROUND_EXPIRED_RELOAD',
          remainingAttempts: currentAttempts,
          messageAr:
            'تم تحديث بيانات هذه المجموعة — جاري تحميل مجموعة جديدة لك دون خسارة أي محاولة.',
        };
      }
      throw cipherErr;
    }

    const sealedCard = sealedCards.find((c) => c.cardId === cardId);
    if (!sealedCard) {
      return {
        kind: 'ERROR',
        errorCode: 'ROUND_EXPIRED_RELOAD',
        remainingAttempts: currentAttempts,
        messageAr: 'البطاقة غير موجودة داخل هذه الجولة — جاري تحديث البطاقات.',
      };
    }

    const existingRevealedIds = parseJsonStringArray(
      roundData.revealed_card_ids_json
    );
    const existingRevealedCount =
      typeof roundData.revealed_count === 'number' &&
      Number.isFinite(roundData.revealed_count)
        ? Math.max(0, Math.floor(roundData.revealed_count))
        : existingRevealedIds.length;
    if (existingRevealedIds.includes(cardId)) {
      return {
        kind: 'ERROR',
        errorCode: 'CARD_ALREADY_REVEALED',
        remainingAttempts: currentAttempts,
        messageAr: 'تم كشف هذه البطاقة مسبقاً.',
      };
    }
    if (
      roundData.status === 'COMPLETED' ||
      existingRevealedCount >= NITRO_CARDS_PER_ROUND
    ) {
      return {
        kind: 'ERROR',
        errorCode: 'ROUND_ALREADY_COMPLETED',
        remainingAttempts: currentAttempts,
        messageAr: 'تم كشف جميع بطاقات هذه الجولة مسبقاً.',
      };
    }

    const nowMillis = Math.max(1, Math.floor(Date.now()));
    const safeCardIndex = Math.max(
      0,
      Math.min(NITRO_CARDS_PER_ROUND - 1, Math.floor(Number(sealedCard.cardIndex) || 0))
    );
    const cardCreatedAtMillis =
      Number.isFinite(sealedCard.createdAtMillis) && sealedCard.createdAtMillis > 0
        ? Math.floor(sealedCard.createdAtMillis)
        : Math.max(1, Math.floor(Number(roundData.created_at_millis) || nowMillis));
    const nextRemainingAttempts = currentAttempts - 1;
    const nextRevealedIds = Array.from(new Set([...existingRevealedIds, cardId]));
    const nextRevealedCount = existingRevealedCount + 1;
    const isNowCompleted =
      nextRevealedCount >= NITRO_CARDS_PER_ROUND ||
      nextRevealedIds.length >= NITRO_CARDS_PER_ROUND;

    const userName = (
      String(userData.full_name ?? 'مشترك نيترو').trim() || 'مشترك نيترو'
    ).slice(0, 120);
    const userPhone = String(userData.phone ?? '').trim().slice(0, 32);

    const isWinner = sealedCard.isWinner;
    const targetPrizeProfile = isWinner
      ? (sealedCard.prizeProfile || DEFAULT_PRIZE_PROFILE_LABEL).slice(0, 120)
      : null;
    const activeRoundMatchesUser =
      typeof userData.active_nitro_round_id === 'string' &&
      userData.active_nitro_round_id.trim() === roundId;

    // On a winning card, try claiming an AVAILABLE code from game_prize_pool atomically
    // before ever falling back to PENDING_STOCK backorder.
    let claimedPrize: {
      id: string;
      code: string;
      maskedCode: string;
      prizeProfile: string;
    } | null = null;

    if (isWinner && targetPrizeProfile && activeRoundMatchesUser) {
      if (!hasFetchedCandidates && !canFallbackToBackorder) {
        return {
          kind: 'RETRY_PRIZE_CANDIDATES',
          preferredProfile: targetPrizeProfile,
        };
      }

      if (currentCandidates.length > 0) {
        const candidateSnaps = await Promise.all(
          currentCandidates.map((pid) =>
            tx.get(doc(db, 'game_prize_pool', pid))
          )
        );
        for (const snap of candidateSnaps) {
          if (!snap.exists()) continue;
          const pData = snap.data() as Record<string, unknown>;
          if (!isValidGamePrizePoolCandidateData(snap.id, pData)) continue;
          const code = String(pData.code).trim();
          const rawMasked = String(pData.masked_code ?? '').trim();
          const resolvedMasked = (
            rawMasked || maskVoucherForAdRecord(code) || '••••'
          ).slice(0, 64);
          const rawProfile = String(pData.prize_profile ?? '').trim();
          const resolvedProfile = (
            rawProfile || targetPrizeProfile
          ).slice(0, 120);
          claimedPrize = {
            id: snap.id,
            code,
            maskedCode: resolvedMasked,
            prizeProfile: resolvedProfile,
          };
          break;
        }

        // All pre-fetched candidates were taken concurrently by other winners — retry once more before backorder.
        if (!claimedPrize && !canFallbackToBackorder) {
          return {
            kind: 'RETRY_PRIZE_CANDIDATES',
            preferredProfile: targetPrizeProfile,
          };
        }
      }
    }

    const outcome: NitroScratchCardOutcome = !isWinner
      ? 'LOSS'
      : claimedPrize
      ? 'WIN'
      : 'PENDING_STOCK';
    const prizeProfile = !isWinner
      ? null
      : claimedPrize
      ? claimedPrize.prizeProfile
      : targetPrizeProfile;
    const statusMessageAr = (
      !isWinner
        ? NITRO_CARDS_LOSS_MESSAGE_AR
        : claimedPrize
        ? NITRO_CARDS_WIN_MESSAGE_AR
        : NITRO_CARDS_OUT_OF_STOCK_CUSTOMER_MESSAGE_AR
    ).slice(0, 300);

    const cardRecord: NitroScratchCardRecord = {
      cardId,
      cardIndex: safeCardIndex,
      roundId,
      uid: user.uid,
      createdAtMillis: cardCreatedAtMillis,
      revealedAtMillis: nowMillis,
      outcome,
      isWinner,
      prizeId: claimedPrize ? claimedPrize.id : null,
      prizeProfile,
      prizeCode: claimedPrize ? claimedPrize.code : null,
      maskedPrizeCode: claimedPrize ? claimedPrize.maskedCode : null,
      attemptConsumed: true,
      revealRequestId: requestId,
      statusMessageAr,
    };

    if (claimedPrize) {
      tx.update(doc(db, 'game_prize_pool', claimedPrize.id), {
        status: 'REWARDED',
        assigned_to_uid: user.uid,
        assigned_to_name: userName,
        delivered_at_millis: nowMillis,
        updated_at: serverTimestamp(),
      });
    }

    tx.set(recRef, {
      card_id: cardId,
      card_index: safeCardIndex,
      round_id: roundId,
      uid: user.uid,
      created_at_millis: cardCreatedAtMillis,
      revealed_at_millis: nowMillis,
      outcome,
      is_winner: isWinner,
      prize_id: claimedPrize ? claimedPrize.id : null,
      prize_profile: prizeProfile,
      prize_code: claimedPrize ? claimedPrize.code : null,
      masked_prize_code: claimedPrize ? claimedPrize.maskedCode : null,
      attempt_consumed: true,
      reveal_request_id: requestId,
      status_message_ar: statusMessageAr,
      revealed_at: serverTimestamp(),
    });

    if (claimedPrize) {
      tx.set(doc(db, 'user_my_prizes', cardId), {
        prize_delivery_id: cardId,
        uid: user.uid,
        card_id: cardId,
        round_id: roundId,
        prize_id: claimedPrize.id,
        prize_profile: claimedPrize.prizeProfile,
        prize_code: claimedPrize.code,
        masked_code: claimedPrize.maskedCode,
        source_game: 'NITRO_CARDS',
        status: 'DELIVERED',
        awarded_at_millis: nowMillis,
        delivered_at_millis: nowMillis,
        acknowledged_at_millis: null,
        fulfilled_from_backorder: false,
        delivered_at: serverTimestamp(),
      });
    }

    tx.update(roundRef, {
      status: isNowCompleted ? 'COMPLETED' : 'ACTIVE',
      revealed_count: nextRevealedCount,
      revealed_card_ids_json: JSON.stringify(nextRevealedIds),
      completed_at_millis: isNowCompleted ? nowMillis : null,
      updated_at: serverTimestamp(),
    });

    // Minimal proven user attempt decrement (matches server/nitroCardsHandler.ts)
    tx.update(
      userRef,
      buildNitroUserAttemptDecrementPatch(nextRemainingAttempts, serverTimestamp())
    );

    let backorderCreated: NitroPrizeBackorderRecord | null = null;
    if (isWinner && !claimedPrize && prizeProfile) {
      backorderCreated = {
        backorderId: cardId,
        cardId,
        roundId,
        uid: user.uid,
        userName,
        userPhone,
        prizeProfile,
        status: 'PENDING_STOCK',
        createdAtMillis: nowMillis,
        fulfilledAtMillis: null,
        fulfilledPrizeId: null,
        fulfilledMaskedCode: null,
        customerNotifiedAtMillis: null,
      };

      tx.set(doc(db, 'nitro_prize_backorders', cardId), {
        backorder_id: cardId,
        card_id: cardId,
        round_id: roundId,
        uid: user.uid,
        user_name: userName,
        user_phone: userPhone,
        prize_profile: prizeProfile,
        status: 'PENDING_STOCK',
        created_at_millis: nowMillis,
        fulfilled_at_millis: null,
        fulfilled_prize_id: null,
        fulfilled_masked_code: null,
        customer_notified_at_millis: null,
        created_at: serverTimestamp(),
      });

      const alertId = `stockout_${cardId}`;
      tx.set(doc(db, 'admin_alerts', alertId), {
        alert_id: alertId,
        type: 'PRIZE_STOCK_DEPLETED',
        severity: 'HIGH',
        triggered_by_uid: user.uid,
        triggered_by_card_id: cardId,
        triggered_by_round_id: roundId,
        pending_backorders_count: 1,
        message_ar: buildAdminStockOutAlertMessageAr({
          userName,
          prizeProfile,
          pendingCount: 1,
        }).slice(0, 400),
        created_at_millis: nowMillis,
        resolved_at_millis: null,
        resolved: false,
        created_at: serverTimestamp(),
      });
    }

    return {
      kind: 'REVEALED',
      cardRecord,
      backorderCreated,
      sealedCards,
      createdAtMillis:
        Number.isFinite(Number(roundData.created_at_millis)) &&
        Number(roundData.created_at_millis) > 0
          ? Math.floor(Number(roundData.created_at_millis))
          : nowMillis,
      completedAtMillis: isNowCompleted ? nowMillis : null,
      isNowCompleted,
      revealedCardIds: nextRevealedIds,
      remainingAttempts: nextRemainingAttempts,
    };
  })
        );
      } catch (attemptErr) {
        const attemptCode = extractFirestoreErrorCode(attemptErr);
        // If a pre-fetched game_prize_pool doc was concurrently claimed (status != 'AVAILABLE')
        // or malformed, tx.get throws permission-denied/not-found. Fall back cleanly to
        // PENDING_STOCK so the customer's winning card reveal succeeds instead of failing.
        if (
          currentCandidates.length > 0 &&
          !poolExhausted &&
          (attemptCode === 'permission-denied' || attemptCode === 'not-found')
        ) {
          console.warn(
            '[NITRO] game_prize_pool candidate contention/permission fallback to PENDING_STOCK:',
            { roundId, cardId, attemptCode, candidateCount: currentCandidates.length }
          );
          candidatePrizeIds = [];
          poolExhausted = true;
          continue;
        }
        throw attemptErr;
      }

      if (txRes.kind === 'RETRY_PRIZE_CANDIDATES') {
        candidatePrizeIds = await fetchAvailableGamePrizeCandidateIds(
          txRes.preferredProfile
        );
        hasFetchedCandidates = true;
        if (candidatePrizeIds.length === 0) {
          poolExhausted = true;
        }
        continue;
      }

      break;
    }
  } catch (err) {
    // Re-throw network/offline errors so nitroCardsService queues the offline idempotent op cleanly
    if (isFirestoreConnectivityError(err)) {
      throw err;
    }
    const errCode = extractFirestoreErrorCode(err);
    console.error('[NITRO] revealNitroCardDirect transaction failed:', errCode || err, {
      roundId,
      cardId,
      requestId,
      candidateCount: candidatePrizeIds.length,
      poolExhausted,
      message: err instanceof Error ? err.message : String(err ?? ''),
    });

    // Safe race-recovery check: if a previous retry actually committed this cardId, return confirmed result
    try {
      const committedSnap = await getDoc(doc(db, 'nitro_card_records', cardId));
      if (committedSnap.exists()) {
        const committed = decodeCardRecordDoc(
          committedSnap.data() as Record<string, unknown>
        );
        if (committed.uid === user.uid && committed.revealRequestId === requestId) {
          let publicState: NitroScratchRoundPublicState | null = null;
          let latestAttempts: number | undefined;
          try {
            const [hydrated, latestUserSnap] = await Promise.all([
              hydrateDirectRound({ uid: user.uid, roundId }),
              getDoc(doc(db, 'users', user.uid)),
            ]);
            if (latestUserSnap.exists()) {
              const rawAttempts = (latestUserSnap.data() as Record<string, unknown>)
                .remaining_game_attempts;
              if (typeof rawAttempts === 'number' && Number.isFinite(rawAttempts)) {
                latestAttempts = Math.max(0, Math.floor(rawAttempts));
              }
            }
            if (hydrated) {
              publicState = {
                ...buildPublicRoundState({
                  round: hydrated,
                  remainingAttempts: latestAttempts ?? 0,
                }),
                gameEnabled,
                revealThresholdPercent,
              };
            }
          } catch {
            // Non-fatal hydration during recovery
          }
          return {
            ok: true,
            idempotentReplay: true,
            attemptDeducted: false,
            cardRecord: committed,
            round: publicState,
            remainingAttempts: latestAttempts,
            gameEnabled,
            revealThresholdPercent,
            messageAr: committed.statusMessageAr,
          };
        }
      }
    } catch {
      // Fall through to structured error response
    }

    return {
      ok: false,
      offlineQueued: false,
      attemptDeducted: false,
      errorCode: errCode ? `FIRESTORE_${errCode.toUpperCase()}` : 'FIRESTORE_ERROR',
      gameEnabled,
      revealThresholdPercent,
      messageAr: mapDirectFirestoreErrorAr(
        err,
        'تعذر حفظ نتيجة كشف البطاقة حالياً. يرجى إعادة المحاولة.'
      ),
    };
  }

  if (txRes.kind === 'RETRY_PRIZE_CANDIDATES') {
    return {
      ok: false,
      offlineQueued: false,
      attemptDeducted: false,
      errorCode: 'PRIZE_CLAIM_CONTENTION',
      gameEnabled,
      revealThresholdPercent,
      messageAr: 'تعذر حجز كود الجائزة حالياً بسبب تزاحم الطلبات. يرجى إعادة المحاولة.',
    };
  }

  if (txRes.kind === 'ERROR') {
    let publicState: NitroScratchRoundPublicState | null = null;
    try {
      const hydrated = await hydrateDirectRound({ uid: user.uid, roundId });
      if (hydrated) {
        publicState = {
          ...buildPublicRoundState({
            round: hydrated,
            remainingAttempts: txRes.remainingAttempts ?? 0,
          }),
          gameEnabled,
          revealThresholdPercent,
        };
      }
    } catch {
      // Non-fatal
    }
    return {
      ok: false,
      errorCode: txRes.errorCode,
      attemptDeducted: false,
      cardRecord: txRes.cardRecord,
      round: publicState,
      remainingAttempts: txRes.remainingAttempts,
      gameEnabled,
      revealThresholdPercent,
      messageAr: txRes.messageAr,
    };
  }

  if (txRes.kind === 'IDEMPOTENT_REPLAY') {
    let publicState: NitroScratchRoundPublicState | null = null;
    try {
      const hydrated = await hydrateDirectRound({ uid: user.uid, roundId });
      if (hydrated) {
        publicState = {
          ...buildPublicRoundState({
            round: hydrated,
            remainingAttempts: txRes.remainingAttempts,
          }),
          gameEnabled,
          revealThresholdPercent,
        };
      }
    } catch {
      // Non-fatal
    }
    return {
      ok: true,
      idempotentReplay: true,
      attemptDeducted: false,
      cardRecord: txRes.cardRecord,
      round: publicState,
      remainingAttempts: txRes.remainingAttempts,
      gameEnabled,
      revealThresholdPercent,
      messageAr: txRes.cardRecord.statusMessageAr,
    };
  }

  const revealedByCardId = await loadRevealedRecordsByIds(
    user.uid,
    txRes.revealedCardIds
  );
  revealedByCardId[txRes.cardRecord.cardId] = txRes.cardRecord;

  const updatedInternalRound: InternalNitroCardRound = {
    roundId,
    uid: user.uid,
    status: txRes.isNowCompleted ? 'COMPLETED' : 'ACTIVE',
    createdAtMillis: txRes.createdAtMillis,
    completedAtMillis: txRes.completedAtMillis,
    sealedCards: txRes.sealedCards,
    revealedByCardId,
  };

  const publicState: NitroScratchRoundPublicState = {
    ...buildPublicRoundState({
      round: updatedInternalRound,
      remainingAttempts: txRes.remainingAttempts,
    }),
    gameEnabled,
    revealThresholdPercent,
  };

  return {
    ok: true,
    idempotentReplay: false,
    attemptDeducted: true,
    cardRecord: txRes.cardRecord,
    backorderCreated: txRes.backorderCreated,
    round: publicState,
    remainingAttempts: txRes.remainingAttempts,
    gameEnabled,
    revealThresholdPercent,
    messageAr: txRes.cardRecord.statusMessageAr,
  };
}

export async function adminPublishFulfilledPrizeToCloudDirect(
  delivery: UserMyPrizeRecord
): Promise<{ ok: boolean; alreadyDelivered?: boolean; messageAr: string }> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    return {
      ok: false,
      messageAr: 'صلاحية الإدارة العليا مطلوبة لتسليم الجوائز المعلقة.',
    };
  }

  const cardId = delivery.cardId.trim();
  const winnerUid = delivery.uid.trim();
  const roundId = delivery.roundId.trim();
  const prizeId = delivery.prizeId.trim();
  const prizeCode = delivery.prizeCode.trim();
  const prizeProfile =
    delivery.prizeProfile.trim().slice(0, 120) || DEFAULT_PRIZE_PROFILE_LABEL;
  const maskedCode = delivery.maskedCode.trim().slice(0, 32) || '••••';

  if (
    !isSafeDocId(cardId) ||
    !isSafeDocId(winnerUid) ||
    !isSafeDocId(roundId) ||
    !isSafeDocId(prizeId) ||
    prizeCode.length < 4 ||
    prizeCode.length > 64
  ) {
    return {
      ok: false,
      messageAr: 'بيانات تسليم كود الجائزة غير مكتملة أو غير صالحة.',
    };
  }

  try {
    const res = await runTransaction(db, async (tx) => {
      const prizeDeliveryRef = doc(db, 'user_my_prizes', cardId);
      const cardRef = doc(db, 'nitro_card_records', cardId);
      const backorderRef = doc(db, 'nitro_prize_backorders', cardId);
      const alertRef = doc(db, 'admin_alerts', `stockout_${cardId}`);

      const [existingDelivery, cardSnap, backorderSnap, alertSnap] =
        await Promise.all([
          tx.get(prizeDeliveryRef),
          tx.get(cardRef),
          tx.get(backorderRef),
          tx.get(alertRef),
        ]);

      if (existingDelivery.exists()) {
        return {
          ok: true,
          alreadyDelivered: true,
          messageAr: 'تم تسليم جائزة هذه البطاقة مسبقاً لصندوق جوائز العميل.',
        };
      }

      const nowMillis = Date.now();
      const awardedAtMillis = cardSnap.exists()
        ? Number(
            (cardSnap.data() as Record<string, unknown>).revealed_at_millis ??
              nowMillis
          )
        : nowMillis;

      tx.set(prizeDeliveryRef, {
        prize_delivery_id: cardId,
        uid: winnerUid,
        card_id: cardId,
        round_id: roundId,
        prize_id: prizeId,
        prize_profile: prizeProfile,
        prize_code: prizeCode,
        masked_code: maskedCode,
        source_game: 'NITRO_CARDS',
        status: 'DELIVERED',
        awarded_at_millis: awardedAtMillis,
        delivered_at_millis: nowMillis,
        acknowledged_at_millis: null,
        fulfilled_from_backorder: Boolean(delivery.fulfilledFromBackorder),
        delivered_at: serverTimestamp(),
      });

      if (cardSnap.exists()) {
        tx.update(cardRef, {
          outcome: 'WIN',
          prize_id: prizeId,
          prize_profile: prizeProfile,
          prize_code: prizeCode,
          masked_prize_code: maskedCode,
          status_message_ar: NITRO_CARDS_WIN_MESSAGE_AR,
        });
      }

      if (backorderSnap.exists()) {
        tx.update(backorderRef, {
          status: 'FULFILLED',
          fulfilled_at_millis: nowMillis,
          fulfilled_prize_id: prizeId,
          fulfilled_masked_code: maskedCode,
          customer_notified_at_millis: nowMillis,
        });
      }

      if (alertSnap.exists()) {
        tx.update(alertRef, {
          resolved: true,
          resolved_at_millis: nowMillis,
        });
      }

      return {
        ok: true,
        alreadyDelivered: false,
        messageAr:
          'تم تسليم كود الجائزة بنجاح إلى صندوق جوائز العميل وتحديث سجل البطاقة.',
      };
    });
    return res;
  } catch (err) {
    return {
      ok: false,
      messageAr: mapDirectFirestoreErrorAr(
        err,
        'تعذر مزامنة تسليم الجائزة مع السحابة حالياً.'
      ),
    };
  }
}

export async function claimFirstLoginCardAttemptsDirect(params: {
  cardCode: string;
  totalCardBytes: number;
  totalCardSeconds?: number;
  speedProfile?: string;
}): Promise<CardFirstLoginGrantResult> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    return {
      ok: false,
      alreadyGranted: false,
      grantedAttempts: 0,
      nextRemainingAttempts: 0,
      messageAr:
        'سجّل دخولك بحساب التطبيق المؤكد أولاً لربط نقاط نيترو للكرت برصيدك التراكمي.',
    };
  }

  const rawCardCode = params.cardCode.trim();
  if (rawCardCode.length < 3) {
    return {
      ok: false,
      alreadyGranted: false,
      grantedAttempts: 0,
      nextRemainingAttempts: 0,
      messageAr: 'رقم الكرت غير صالح.',
    };
  }

  try {
    const voucherHash = await sha256Hex16WebCrypto(rawCardCode);
    const totalCardBytes =
      typeof params.totalCardBytes === 'number' &&
      Number.isFinite(params.totalCardBytes)
        ? Math.max(0, Math.floor(params.totalCardBytes))
        : 0;
    const totalCardSeconds =
      typeof params.totalCardSeconds === 'number' &&
      Number.isFinite(params.totalCardSeconds)
        ? Math.max(0, Math.floor(params.totalCardSeconds))
        : 0;
    const speedProfile = (params.speedProfile || '').trim();

    return await runTransaction<CardFirstLoginGrantResult>(db, async (tx) => {
      const userRef = doc(db, 'users', user.uid);
      const grantRef = doc(db, 'card_first_login_grants', voucherHash);
      const govRef = doc(db, 'app_settings', 'wheel_governance');

      const [userSnap, grantSnap, govSnap] = await Promise.all([
        tx.get(userRef),
        tx.get(grantRef),
        tx.get(govRef),
      ]);

      if (!userSnap.exists()) {
        return {
          ok: false,
          alreadyGranted: false,
          grantedAttempts: 0,
          nextRemainingAttempts: 0,
          messageAr: 'حساب العميل غير متاح.',
        };
      }

      const userData = userSnap.data() as Record<string, unknown>;
      if (userData.is_deleted === true) {
        return {
          ok: false,
          alreadyGranted: false,
          grantedAttempts: 0,
          nextRemainingAttempts: 0,
          messageAr: 'حساب العميل غير متاح.',
        };
      }

      const currentAttempts =
        typeof userData.remaining_game_attempts === 'number'
          ? Math.max(0, Math.floor(userData.remaining_game_attempts))
          : 0;

      if (grantSnap.exists()) {
        return {
          ok: true,
          alreadyGranted: true,
          grantedAttempts: 0,
          nextRemainingAttempts: currentAttempts,
          messageAr: 'تم منح نقاط نيترو لهذا الكرت مسبقاً — رصيدك التراكمي محفوظ.',
        };
      }

      const parsedGov = govSnap.exists()
        ? parseCardGrantGovernanceDoc(govSnap.data() as Record<string, unknown>)
        : null;
      if (!parsedGov || parsedGov.cardTierRules.length === 0) {
        return {
          ok: true,
          alreadyGranted: false,
          grantedAttempts: 0,
          nextRemainingAttempts: currentAttempts,
          messageAr: 'لا توجد إعدادات نقاط نيترو مخصصة لفئات الكروت بعد.',
        };
      }

      const matchedTier = matchCardTierBySessionUsage({
        totalCardBytes,
        totalCardSeconds,
        speedProfile,
        cardTiers: parsedGov.cardTierRules,
        allowUnmatchedFallback: false,
      });

      if (!matchedTier || !matchedTier.enabled || matchedTier.initialAttempts <= 0) {
        return {
          ok: true,
          alreadyGranted: false,
          grantedAttempts: 0,
          nextRemainingAttempts: currentAttempts,
          matchedTierLabel: matchedTier?.label,
          messageAr: matchedTier
            ? `فئة ${matchedTier.label} معطلة أو لا تمنح نقاط نيترو حالياً.`
            : 'لم يتم العثور على فئة مطابقة لهذا الكرت.',
        };
      }

      const grantAmount = Math.min(
        50,
        Math.max(1, Math.floor(matchedTier.initialAttempts))
      );
      const nextAttempts = Math.min(1_000_000, currentAttempts + grantAmount);
      const maskedVoucher = maskVoucherForAdRecord(rawCardCode);

      tx.set(grantRef, {
        voucher_hash: voucherHash,
        masked_voucher: maskedVoucher,
        uid: user.uid,
        tier_id: matchedTier.tierId,
        tier_label: matchedTier.label,
        granted_attempts: grantAmount,
        granted_at: serverTimestamp(),
      });

      tx.update(userRef, {
        remaining_game_attempts: nextAttempts,
        last_card_grant_id: voucherHash,
        updated_at: serverTimestamp(),
      });

      return {
        ok: true,
        alreadyGranted: false,
        grantedAttempts: grantAmount,
        nextRemainingAttempts: nextAttempts,
        matchedTierLabel: matchedTier.label,
        messageAr: `تمت إضافة +${grantAmount} نقاط نيترو لفئة (${matchedTier.label}) بنجاح.`,
      };
    });
  } catch (err) {
    return {
      ok: false,
      alreadyGranted: false,
      grantedAttempts: 0,
      nextRemainingAttempts: 0,
      messageAr: mapDirectFirestoreErrorAr(
        err,
        'تعذر احتساب نقاط نيترو للكرت من الخادم حالياً.'
      ),
    };
  }
}
