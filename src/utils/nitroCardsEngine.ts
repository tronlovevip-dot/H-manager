import type {
  AdminStockAlertRecord,
  NitroCardPendingOp,
  NitroCardsProbabilitySegment,
  NitroCardsProbabilityTable,
  NitroPrizeBackorderRecord,
  NitroScratchCardOutcome,
  NitroScratchCardPublicView,
  NitroScratchCardRecord,
  NitroScratchRoundPublicState,
  NitroSealedCardOutcome,
  PrizeVoucherRecord,
  UserMyPrizeRecord,
  WheelGovernanceConfig,
  WheelPrizeOddsRule,
} from '../types/nitroFeatures';
import { DEFAULT_PRIZE_PROFILE_LABEL } from './wheelControlLogic';

export const NITRO_CARDS_PER_ROUND = 6 as const;
export const BASIS_POINTS_TOTAL = 10_000 as const;

export const NITRO_CARDS_OUT_OF_STOCK_CUSTOMER_MESSAGE_AR =
  'لا توجد جوائز حالياً، سيتم إرسالها إلى صندوق رسائلك وصندوق جوائزي عند توفرها.';

export const NITRO_CARDS_OUT_OF_ATTEMPTS_MESSAGE_AR =
  'نفذت محاولاتك حالياً. يمكنك الحصول على محاولات إضافية لمتابعة اللعب في بطائق نيترو.';

export const NITRO_CARDS_WIN_MESSAGE_AR =
  'مبروك! ربحت جائزة في بطائق نيترو وتم حفظ كود الجائزة في صندوق جوائزي.';

export const NITRO_CARDS_LOSS_MESSAGE_AR =
  'حظاً أوفر في البطاقة القادمة! يمكنك كشط بطاقة أخرى من المجموعة.';

export const NITRO_CARDS_OFFLINE_BLOCKED_MESSAGE_AR =
  'لا يمكن تأكيد نتيجة البطاقة بدون اتصال بالخادم. تم حفظ طلبك وسيتم التحقق والمزامنة تلقائياً فور عودة الإنترنت.';

export const NITRO_CARDS_RESTOCK_NOTIFICATION_TITLE_AR =
  'تم إرسال جائزتك من بطائق نيترو';

export function buildRestockCustomerNotificationAr(params: {
  prizeProfile: string;
  maskedCode: string;
}): string {
  return `مبروك! تم توفير وإرسال جائزتك المعلقة من بطائق نيترو (${params.prizeProfile}) — الكود (${params.maskedCode}) متاح الآن في صندوق جوائزي الخاص بك.`;
}

export function buildAdminStockOutAlertMessageAr(params: {
  userName: string;
  prizeProfile: string;
  pendingCount: number;
}): string {
  return `تنبيه نفاد مخزون الجوائز: ربح العميل (${params.userName || 'مشترك نيترو'}) جائزة (${params.prizeProfile}) في بطائق نيترو ولا توجد أكواد متاحة حالياً. عدد الجوائز المعلقة بانتظار التزويد: ${params.pendingCount}.`;
}

/**
 * Builds an exact 100.00% (10,000 basis points) probability table from Admin governance rules.
 * Supports explicit win tiers + explicit loss probability (100% - sum(win tiers)).
 * Zero fake near-miss skew or client-side overrides.
 */
const FALLBACK_NITRO_GOVERNANCE: WheelGovernanceConfig = {
  cardTierRules: [],
  oddsMode: 'CUSTOM',
  unifiedRatePercent: 25,
  selectedPrizeTierIds: ['default-prize'],
  prizeOddsRules: [
    {
      tierId: 'default-prize',
      prizeProfile: DEFAULT_PRIZE_PROFILE_LABEL,
      enabled: true,
      probabilityPercent: 25,
    },
  ],
  updatedByUid: 'system-default',
  updatedAtMillis: 0,
};

export function buildNitroProbabilityTable(
  governance?: WheelGovernanceConfig | null
): NitroCardsProbabilityTable {
  const safeGov = governance ?? FALLBACK_NITRO_GOVERNANCE;
  const enabledWinRules: WheelPrizeOddsRule[] = (safeGov.prizeOddsRules ?? []).filter(
    (r: WheelPrizeOddsRule) =>
      Boolean(r) &&
      r.enabled &&
      typeof r.probabilityPercent === 'number' &&
      Number.isFinite(r.probabilityPercent) &&
      r.probabilityPercent > 0
  );

  let rawWinBp: Array<{ rule: WheelPrizeOddsRule; bp: number }> = enabledWinRules.map(
    (rule) => ({
      rule,
      bp: Math.max(0, Math.round(rule.probabilityPercent * 100)),
    })
  );

  // Respect UNIFIED mode by scaling total win odds to unifiedRatePercent if configured
  if (
    safeGov.oddsMode === 'UNIFIED' &&
    typeof safeGov.unifiedRatePercent === 'number' &&
    Number.isFinite(safeGov.unifiedRatePercent)
  ) {
    const targetUnifiedBp = Math.max(
      0,
      Math.min(BASIS_POINTS_TOTAL, Math.round(safeGov.unifiedRatePercent * 100))
    );
    if (rawWinBp.length === 0 && targetUnifiedBp > 0) {
      rawWinBp = [
        {
          rule: {
            tierId: 'unified-default',
            prizeProfile: DEFAULT_PRIZE_PROFILE_LABEL,
            probabilityPercent: targetUnifiedBp / 100,
            enabled: true,
          },
          bp: targetUnifiedBp,
        },
      ];
    } else if (rawWinBp.length > 0) {
      const sumRaw = rawWinBp.reduce((acc, item) => acc + item.bp, 0);
      if (sumRaw > 0) {
        let assigned = 0;
        rawWinBp = rawWinBp.map((item, idx) => {
          if (idx === rawWinBp.length - 1) {
            return { rule: item.rule, bp: Math.max(0, targetUnifiedBp - assigned) };
          }
          const scaled = Math.floor((item.bp / sumRaw) * targetUnifiedBp);
          assigned += scaled;
          return { rule: item.rule, bp: scaled };
        });
      }
    }
  }

  // Clamp total win basis points to [0, 10000] so win + loss is ALWAYS strictly 10000 bp (100.00%)
  const rawTotalWinBp = rawWinBp.reduce((acc, item) => acc + item.bp, 0);
  if (rawTotalWinBp > BASIS_POINTS_TOTAL) {
    let assigned = 0;
    rawWinBp = rawWinBp.map((item, idx) => {
      if (idx === rawWinBp.length - 1) {
        return { rule: item.rule, bp: Math.max(0, BASIS_POINTS_TOTAL - assigned) };
      }
      const scaled = Math.floor((item.bp / rawTotalWinBp) * BASIS_POINTS_TOTAL);
      assigned += scaled;
      return { rule: item.rule, bp: scaled };
    });
  }

  const segments: NitroCardsProbabilitySegment[] = [];
  let cursor = 0;

  for (const entry of rawWinBp) {
    if (entry.bp <= 0) continue;
    const startBp = cursor;
    const endBp = Math.min(BASIS_POINTS_TOTAL, cursor + entry.bp);
    const width = endBp - startBp;
    if (width <= 0) continue;
    segments.push({
      ruleId: entry.rule.tierId,
      label: entry.rule.prizeProfile.trim() || DEFAULT_PRIZE_PROFILE_LABEL,
      isWinner: true,
      probabilityPercent: Number((width / 100).toFixed(2)),
      basisPoints: width,
      startBp,
      endBp,
    });
    cursor = endBp;
  }

  const totalWinBasisPoints = cursor;
  const lossBasisPoints = BASIS_POINTS_TOTAL - totalWinBasisPoints;

  if (lossBasisPoints > 0) {
    segments.push({
      ruleId: null,
      label: 'عدم فوز',
      isWinner: false,
      probabilityPercent: Number((lossBasisPoints / 100).toFixed(2)),
      basisPoints: lossBasisPoints,
      startBp: cursor,
      endBp: BASIS_POINTS_TOTAL,
    });
  }

  return {
    totalBasisPoints: BASIS_POINTS_TOTAL,
    totalWinBasisPoints,
    lossBasisPoints,
    totalWinPercent: Number((totalWinBasisPoints / 100).toFixed(2)),
    lossPercent: Number((lossBasisPoints / 100).toFixed(2)),
    segments,
  };
}

/**
 * Pure deterministic evaluator mapping a CSPRNG integer in [0, 9999] onto the 100% probability table.
 */
export function evaluateRollAgainstProbabilityTable(
  table: NitroCardsProbabilityTable,
  rollBasisPoints: number
): {
  isWinner: boolean;
  prizeRuleId: string | null;
  prizeProfile: string | null;
  clampedRollBp: number;
} {
  const clamped = Math.max(
    0,
    Math.min(BASIS_POINTS_TOTAL - 1, Math.floor(rollBasisPoints))
  );
  for (const seg of table.segments) {
    if (clamped >= seg.startBp && clamped < seg.endBp) {
      return {
        isWinner: seg.isWinner,
        prizeRuleId: seg.isWinner ? seg.ruleId : null,
        prizeProfile: seg.isWinner ? seg.label : null,
        clampedRollBp: clamped,
      };
    }
  }
  return {
    isWinner: false,
    prizeRuleId: null,
    prizeProfile: null,
    clampedRollBp: clamped,
  };
}

export interface InternalNitroCardRound {
  roundId: string;
  uid: string;
  status: 'ACTIVE' | 'COMPLETED';
  createdAtMillis: number;
  completedAtMillis: number | null;
  /** Immutable pre-determined sealed outcomes for all 6 cards */
  sealedCards: ReadonlyArray<NitroSealedCardOutcome>;
  /** Confirmed auditable records keyed by cardId */
  revealedByCardId: Record<string, NitroScratchCardRecord>;
}

/**
 * Validates whether the customer is eligible to generate a new 6-card round.
 * Rules:
 *  - Cannot create a new round if remainingAttempts < 1.
 *  - Cannot create a new round while an existing round still has unrevealed cards.
 */
export function validateCanCreateSixCardBatch(params: {
  activeRound: Pick<InternalNitroCardRound, 'status' | 'sealedCards' | 'revealedByCardId'> | null;
  remainingAttempts: number;
}): {
  allowed: boolean;
  reasonCode: 'OK' | 'NO_ATTEMPTS' | 'ACTIVE_ROUND_INCOMPLETE';
  messageAr: string;
} {
  const attempts = Math.max(0, Math.floor(params.remainingAttempts));
  if (params.activeRound) {
    const revealedCount = Object.keys(params.activeRound.revealedByCardId).length;
    const isComplete =
      params.activeRound.status === 'COMPLETED' ||
      revealedCount >= NITRO_CARDS_PER_ROUND;
    if (!isComplete) {
      return {
        allowed: false,
        reasonCode: 'ACTIVE_ROUND_INCOMPLETE',
        messageAr: 'لديك مجموعة بطاقات نشطة بالفعل. أكمل كشط البطاقات الست قبل طلب مجموعة جديدة.',
      };
    }
  }

  if (attempts < 1) {
    return {
      allowed: false,
      reasonCode: 'NO_ATTEMPTS',
      messageAr: NITRO_CARDS_OUT_OF_ATTEMPTS_MESSAGE_AR,
    };
  }

  return {
    allowed: true,
    reasonCode: 'OK',
    messageAr: 'مؤهل لإنشاء مجموعة جديدة من 6 بطائق نيترو.',
  };
}

/**
 * Generates an immutable 6-card batch with pre-determined server outcomes.
 * Caller MUST provide a server-trusted CSPRNG for `nextRandomBasisPoints` (e.g. `crypto.randomInt(0, 10000)`).
 */
export function createSixCardBatch(params: {
  uid: string;
  roundId: string;
  governance?: WheelGovernanceConfig | null;
  nowMillis: number;
  nextRandomBasisPoints: () => number;
  createCardId: (roundId: string, cardIndex: number) => string;
}): InternalNitroCardRound {
  const cleanUid = params.uid.trim();
  const cleanRoundId = params.roundId.trim();
  if (!cleanUid) {
    throw new Error('معرف العميل مطلوب لإنشاء مجموعة بطائق نيترو.');
  }
  if (!cleanRoundId) {
    throw new Error('معرف الجولة مطلوب لإنشاء مجموعة بطائق نيترو.');
  }

  const probabilityTable = buildNitroProbabilityTable(params.governance);
  const sealedCards: NitroSealedCardOutcome[] = [];
  const seenCardIds = new Set<string>();

  for (let cardIndex = 0; cardIndex < NITRO_CARDS_PER_ROUND; cardIndex++) {
    const cardId = params.createCardId(cleanRoundId, cardIndex).trim();
    if (!cardId || seenCardIds.has(cardId)) {
      throw new Error('تعذر توليد معرف فريد لكل بطاقة داخل المجموعة.');
    }
    seenCardIds.add(cardId);

    const rollBp = params.nextRandomBasisPoints();
    const rolled = evaluateRollAgainstProbabilityTable(probabilityTable, rollBp);

    sealedCards.push(
      Object.freeze({
        cardId,
        cardIndex,
        uid: cleanUid,
        roundId: cleanRoundId,
        isWinner: rolled.isWinner,
        prizeProfile: rolled.prizeProfile,
        prizeRuleId: rolled.prizeRuleId,
        rollBasisPoints: rolled.clampedRollBp,
        createdAtMillis: params.nowMillis,
      })
    );
  }

  if (sealedCards.length !== NITRO_CARDS_PER_ROUND) {
    throw new Error('يجب أن تحتوي كل جولة على 6 بطاقات بالضبط.');
  }

  return {
    roundId: cleanRoundId,
    uid: cleanUid,
    status: 'ACTIVE',
    createdAtMillis: params.nowMillis,
    completedAtMillis: null,
    sealedCards: Object.freeze(sealedCards),
    revealedByCardId: {},
  };
}

/**
 * Projects an internal round into the strictly zero-leak public view safe for browser/mobile clients.
 * Hidden cards expose ONLY { cardId, cardIndex, status: 'HIDDEN' } — never outcome, isWinner, or prizeCode.
 */
export function buildPublicRoundState(params: {
  round: InternalNitroCardRound;
  remainingAttempts: number;
}): NitroScratchRoundPublicState {
  const safeAttempts = Math.max(0, Math.floor(params.remainingAttempts));
  const cards: NitroScratchCardPublicView[] = params.round.sealedCards.map((sealed) => {
    const revealed = params.round.revealedByCardId[sealed.cardId];
    if (!revealed) {
      return {
        cardId: sealed.cardId,
        cardIndex: sealed.cardIndex,
        status: 'HIDDEN',
      };
    }
    return {
      cardId: sealed.cardId,
      cardIndex: sealed.cardIndex,
      status: 'REVEALED',
      revealedAtMillis: revealed.revealedAtMillis,
      outcome: revealed.outcome,
      isWinner: revealed.isWinner,
      prizeId: revealed.prizeId,
      prizeProfile: revealed.prizeProfile,
      prizeCode: revealed.prizeCode,
      maskedPrizeCode: revealed.maskedPrizeCode,
      attemptConsumed: revealed.attemptConsumed,
      statusMessageAr: revealed.statusMessageAr,
    };
  });

  const revealedCount = cards.filter((c) => c.status === 'REVEALED').length;
  const allSixRevealed = revealedCount >= NITRO_CARDS_PER_ROUND;
  const outOfAttempts = safeAttempts <= 0;

  return {
    roundId: params.round.roundId,
    uid: params.round.uid,
    status: allSixRevealed ? 'COMPLETED' : 'ACTIVE',
    createdAtMillis: params.round.createdAtMillis,
    completedAtMillis: allSixRevealed
      ? params.round.completedAtMillis ?? Date.now()
      : null,
    totalCards: NITRO_CARDS_PER_ROUND,
    revealedCount,
    cards,
    allSixRevealed,
    showLoadMoreButton: allSixRevealed,
    canLoadMore: allSixRevealed && safeAttempts >= 1,
    outOfAttempts,
    remainingAttempts: safeAttempts,
  };
}

export interface PlainPrizeStockEntry {
  id: string;
  code: string;
  maskedCode: string;
  prizeProfile: string;
  status: PrizeVoucherRecord['status'];
  assignedToUid?: string | null;
  assignedToCardId?: string | null;
  assignedToRoundId?: string | null;
  assignedAtMillis?: number | null;
}

export interface CardRevealTransitionResult {
  ok: boolean;
  idempotentReplay: boolean;
  errorCode?:
    | 'CARD_NOT_FOUND'
    | 'OWNER_MISMATCH'
    | 'CARD_ALREADY_REVEALED'
    | 'NO_ATTEMPTS_REMAINING';
  messageAr: string;
  nextRound: InternalNitroCardRound;
  publicState: NitroScratchRoundPublicState;
  cardRecord: NitroScratchCardRecord | null;
  nextRemainingAttempts: number;
  attemptDeducted: boolean;
  nextStock: PlainPrizeStockEntry[];
  allocatedPrizeEntry: PlainPrizeStockEntry | null;
  myPrizeDelivery: UserMyPrizeRecord | null;
  backorderCreated: NitroPrizeBackorderRecord | null;
  adminStockOutAlert: AdminStockAlertRecord | null;
}

/**
 * Pure, atomic state transition for revealing one scratch card inside an immutable 6-card round.
 * Guarantees:
 *  - Verifies card belongs to caller `uid` and exists in round.
 *  - Idempotent on identical `revealRequestId` (never deducts a second attempt).
 *  - Rejects re-revealing an already revealed card (`CARD_ALREADY_REVEALED`).
 *  - Rejects reveal when `remainingAttempts < 1` (`NO_ATTEMPTS_REMAINING`).
 *  - Deducts exactly 1 attempt.
 *  - On WIN with stock: binds 1 unused code to `(uid, cardId, roundId)` and produces `UserMyPrizeRecord`.
 *  - On WIN without stock: NEVER generates a fake code; marks `PENDING_STOCK`, creates backorder + admin alert.
 */
export function evaluateCardRevealTransition(params: {
  round: InternalNitroCardRound;
  uid: string;
  userName?: string;
  userPhone?: string;
  cardId: string;
  revealRequestId: string;
  remainingAttempts: number;
  stock: PlainPrizeStockEntry[];
  existingPendingBackordersCount?: number;
  nowMillis: number;
}): CardRevealTransitionResult {
  const safeAttempts = Math.max(0, Math.floor(params.remainingAttempts));
  const cleanUid = params.uid.trim();
  const cleanCardId = params.cardId.trim();
  const cleanReqId = params.revealRequestId.trim() || `req_${cleanCardId}`;

  if (params.round.uid !== cleanUid) {
    return {
      ok: false,
      idempotentReplay: false,
      errorCode: 'OWNER_MISMATCH',
      messageAr: 'هذه المجموعة لا تنتمي لحساب العميل الحالي.',
      nextRound: params.round,
      publicState: buildPublicRoundState({
        round: params.round,
        remainingAttempts: safeAttempts,
      }),
      cardRecord: null,
      nextRemainingAttempts: safeAttempts,
      attemptDeducted: false,
      nextStock: params.stock,
      allocatedPrizeEntry: null,
      myPrizeDelivery: null,
      backorderCreated: null,
      adminStockOutAlert: null,
    };
  }

  const sealedCard = params.round.sealedCards.find((c) => c.cardId === cleanCardId);
  if (!sealedCard || sealedCard.uid !== cleanUid) {
    return {
      ok: false,
      idempotentReplay: false,
      errorCode: 'CARD_NOT_FOUND',
      messageAr: 'البطاقة المطلوبة غير موجودة في هذه الجولة.',
      nextRound: params.round,
      publicState: buildPublicRoundState({
        round: params.round,
        remainingAttempts: safeAttempts,
      }),
      cardRecord: null,
      nextRemainingAttempts: safeAttempts,
      attemptDeducted: false,
      nextStock: params.stock,
      allocatedPrizeEntry: null,
      myPrizeDelivery: null,
      backorderCreated: null,
      adminStockOutAlert: null,
    };
  }

  // Check if already revealed
  const existingRecord = params.round.revealedByCardId[cleanCardId];
  if (existingRecord) {
    if (existingRecord.revealRequestId === cleanReqId) {
      // Idempotent retry (e.g., network dropped right after commit) -> return saved result without deducting again
      return {
        ok: true,
        idempotentReplay: true,
        messageAr: existingRecord.statusMessageAr,
        nextRound: params.round,
        publicState: buildPublicRoundState({
          round: params.round,
          remainingAttempts: safeAttempts,
        }),
        cardRecord: existingRecord,
        nextRemainingAttempts: safeAttempts,
        attemptDeducted: false,
        nextStock: params.stock,
        allocatedPrizeEntry: null,
        myPrizeDelivery: null,
        backorderCreated: null,
        adminStockOutAlert: null,
      };
    }

    return {
      ok: false,
      idempotentReplay: false,
      errorCode: 'CARD_ALREADY_REVEALED',
      messageAr: 'تم كشف هذه البطاقة مسبقاً ولا يمكن إعادة كشفها.',
      nextRound: params.round,
      publicState: buildPublicRoundState({
        round: params.round,
        remainingAttempts: safeAttempts,
      }),
      cardRecord: existingRecord,
      nextRemainingAttempts: safeAttempts,
      attemptDeducted: false,
      nextStock: params.stock,
      allocatedPrizeEntry: null,
      myPrizeDelivery: null,
      backorderCreated: null,
      adminStockOutAlert: null,
    };
  }

  // Enforce attempt balance strictly before deducting
  if (safeAttempts < 1) {
    return {
      ok: false,
      idempotentReplay: false,
      errorCode: 'NO_ATTEMPTS_REMAINING',
      messageAr: NITRO_CARDS_OUT_OF_ATTEMPTS_MESSAGE_AR,
      nextRound: params.round,
      publicState: buildPublicRoundState({
        round: params.round,
        remainingAttempts: 0,
      }),
      cardRecord: null,
      nextRemainingAttempts: 0,
      attemptDeducted: false,
      nextStock: params.stock,
      allocatedPrizeEntry: null,
      myPrizeDelivery: null,
      backorderCreated: null,
      adminStockOutAlert: null,
    };
  }

  const nextRemainingAttempts = safeAttempts - 1;
  let nextStock = params.stock;
  let allocatedPrizeEntry: PlainPrizeStockEntry | null = null;
  let myPrizeDelivery: UserMyPrizeRecord | null = null;
  let backorderCreated: NitroPrizeBackorderRecord | null = null;
  let adminStockOutAlert: AdminStockAlertRecord | null = null;

  let outcome: NitroScratchCardOutcome = 'LOSS';
  let prizeId: string | null = null;
  let prizeCode: string | null = null;
  let maskedPrizeCode: string | null = null;
  let resolvedPrizeProfile: string | null = sealedCard.isWinner
    ? sealedCard.prizeProfile || DEFAULT_PRIZE_PROFILE_LABEL
    : null;
  let statusMessageAr = NITRO_CARDS_LOSS_MESSAGE_AR;

  if (sealedCard.isWinner) {
    const preferred = (resolvedPrizeProfile || '').trim();
    // Guard against duplicate assignment for same cardId
    const alreadyBound = params.stock.find(
      (s) => s.assignedToCardId === cleanCardId && s.status !== 'AVAILABLE'
    );
    if (alreadyBound) {
      allocatedPrizeEntry = alreadyBound;
    } else {
      const preferredIdx = preferred
        ? params.stock.findIndex(
            (s) =>
              s.status === 'AVAILABLE' &&
              s.code.trim().length > 0 &&
              s.prizeProfile.trim() === preferred
          )
        : -1;
      const availableIdx =
        preferredIdx !== -1
          ? preferredIdx
          : params.stock.findIndex(
              (s) => s.status === 'AVAILABLE' && s.code.trim().length > 0
            );

      if (availableIdx !== -1) {
        const picked = params.stock[availableIdx];
        const assigned: PlainPrizeStockEntry = {
          ...picked,
          status: 'ASSIGNED',
          assignedToUid: cleanUid,
          assignedToCardId: cleanCardId,
          assignedToRoundId: params.round.roundId,
          assignedAtMillis: params.nowMillis,
        };
        allocatedPrizeEntry = assigned;
        nextStock = params.stock.map((item, idx) =>
          idx === availableIdx ? assigned : item
        );
      }
    }

    if (allocatedPrizeEntry) {
      outcome = 'WIN';
      prizeId = allocatedPrizeEntry.id;
      prizeCode = allocatedPrizeEntry.code;
      maskedPrizeCode = allocatedPrizeEntry.maskedCode;
      resolvedPrizeProfile = allocatedPrizeEntry.prizeProfile;
      statusMessageAr = NITRO_CARDS_WIN_MESSAGE_AR;

      myPrizeDelivery = {
        prizeDeliveryId: cleanCardId,
        uid: cleanUid,
        cardId: cleanCardId,
        roundId: params.round.roundId,
        prizeId: allocatedPrizeEntry.id,
        prizeProfile: allocatedPrizeEntry.prizeProfile,
        prizeCode: allocatedPrizeEntry.code,
        maskedCode: allocatedPrizeEntry.maskedCode,
        sourceGame: 'NITRO_CARDS',
        status: 'DELIVERED',
        awardedAtMillis: params.nowMillis,
        deliveredAtMillis: params.nowMillis,
        acknowledgedAtMillis: null,
        fulfilledFromBackorder: false,
      };
    } else {
      // OUT OF STOCK: NEVER issue a fake code!
      outcome = 'PENDING_STOCK';
      prizeId = null;
      prizeCode = null;
      maskedPrizeCode = null;
      statusMessageAr = NITRO_CARDS_OUT_OF_STOCK_CUSTOMER_MESSAGE_AR;

      const userName = (params.userName || '').trim() || 'مشترك نيترو';
      const userPhone = (params.userPhone || '').trim();
      const targetProfile = resolvedPrizeProfile || DEFAULT_PRIZE_PROFILE_LABEL;

      backorderCreated = {
        backorderId: cleanCardId,
        cardId: cleanCardId,
        roundId: params.round.roundId,
        uid: cleanUid,
        userName,
        userPhone,
        prizeProfile: targetProfile,
        status: 'PENDING_STOCK',
        createdAtMillis: params.nowMillis,
        fulfilledAtMillis: null,
        fulfilledPrizeId: null,
        fulfilledMaskedCode: null,
        customerNotifiedAtMillis: null,
      };

      const nextPendingCount =
        Math.max(0, Math.floor(params.existingPendingBackordersCount ?? 0)) + 1;

      adminStockOutAlert = {
        alertId: `stockout_${cleanCardId}`,
        type: 'PRIZE_STOCK_DEPLETED',
        severity: nextPendingCount >= 3 ? 'CRITICAL' : 'HIGH',
        triggeredByUid: cleanUid,
        triggeredByCardId: cleanCardId,
        triggeredByRoundId: params.round.roundId,
        pendingBackordersCount: nextPendingCount,
        messageAr: buildAdminStockOutAlertMessageAr({
          userName,
          prizeProfile: targetProfile,
          pendingCount: nextPendingCount,
        }),
        createdAtMillis: params.nowMillis,
        resolvedAtMillis: null,
        resolved: false,
      };
    }
  }

  const cardRecord: NitroScratchCardRecord = {
    cardId: cleanCardId,
    cardIndex: sealedCard.cardIndex,
    roundId: params.round.roundId,
    uid: cleanUid,
    createdAtMillis: sealedCard.createdAtMillis,
    revealedAtMillis: params.nowMillis,
    outcome,
    isWinner: sealedCard.isWinner,
    prizeId,
    prizeProfile: resolvedPrizeProfile,
    prizeCode,
    maskedPrizeCode,
    attemptConsumed: true,
    revealRequestId: cleanReqId,
    statusMessageAr,
  };

  const nextRevealedMap: Record<string, NitroScratchCardRecord> = {
    ...params.round.revealedByCardId,
    [cleanCardId]: cardRecord,
  };
  const allRevealed = Object.keys(nextRevealedMap).length >= NITRO_CARDS_PER_ROUND;

  const nextRound: InternalNitroCardRound = {
    ...params.round,
    status: allRevealed ? 'COMPLETED' : 'ACTIVE',
    completedAtMillis: allRevealed ? params.nowMillis : null,
    revealedByCardId: nextRevealedMap,
  };

  return {
    ok: true,
    idempotentReplay: false,
    messageAr: statusMessageAr,
    nextRound,
    publicState: buildPublicRoundState({
      round: nextRound,
      remainingAttempts: nextRemainingAttempts,
    }),
    cardRecord,
    nextRemainingAttempts,
    attemptDeducted: true,
    nextStock,
    allocatedPrizeEntry,
    myPrizeDelivery,
    backorderCreated,
    adminStockOutAlert,
  };
}

export interface BackorderFulfillmentItem {
  backorder: NitroPrizeBackorderRecord;
  allocatedStockEntry: PlainPrizeStockEntry;
  myPrizeDelivery: UserMyPrizeRecord;
  customerNotification: {
    notificationId: string;
    uid: string;
    userName: string;
    userPhone: string;
    titleAr: string;
    messageAr: string;
    createdAtMillis: number;
    cardId: string;
    roundId: string;
  };
}

/**
 * Automatically fulfills oldest pending out-of-stock backorders (FIFO) when Admin adds new prize codes.
 * Delivers each code strictly once to the waiting winner's «صندوق جوائزي» AND generates a customer notification message.
 */
export function fulfillPendingBackordersOnRestock(params: {
  backorders: NitroPrizeBackorderRecord[];
  stock: PlainPrizeStockEntry[];
  nowMillis: number;
}): {
  fulfilledItems: BackorderFulfillmentItem[];
  nextBackorders: NitroPrizeBackorderRecord[];
  nextStock: PlainPrizeStockEntry[];
  remainingPendingCount: number;
  shouldResolveStockOutAlerts: boolean;
} {
  const pendingSorted = params.backorders
    .filter((b) => b.status === 'PENDING_STOCK')
    .slice()
    .sort(
      (a, b) =>
        a.createdAtMillis - b.createdAtMillis || a.cardId.localeCompare(b.cardId)
    );

  const workingStock = params.stock.map((s) => ({ ...s }));
  const fulfilledById = new Map<string, NitroPrizeBackorderRecord>();
  const fulfilledItems: BackorderFulfillmentItem[] = [];

  for (const bo of pendingSorted) {
    // Guard against duplicate assignment if a code was already bound to this cardId
    const alreadyBound = workingStock.find(
      (s) => s.assignedToCardId === bo.cardId && s.status !== 'AVAILABLE'
    );
    if (alreadyBound) {
      continue;
    }

    const preferred = bo.prizeProfile.trim();
    const preferredIdx = preferred
      ? workingStock.findIndex(
          (s) =>
            s.status === 'AVAILABLE' &&
            s.code.trim().length > 0 &&
            s.prizeProfile.trim() === preferred
        )
      : -1;
    const availIdx =
      preferredIdx !== -1
        ? preferredIdx
        : workingStock.findIndex(
            (s) => s.status === 'AVAILABLE' && s.code.trim().length > 0
          );

    if (availIdx === -1) {
      break; // Stock exhausted again
    }

    const picked = workingStock[availIdx];
    const assigned: PlainPrizeStockEntry = {
      ...picked,
      status: 'DELIVERED',
      assignedToUid: bo.uid,
      assignedToCardId: bo.cardId,
      assignedToRoundId: bo.roundId,
      assignedAtMillis: params.nowMillis,
    };
    workingStock[availIdx] = assigned;

    const updatedBackorder: NitroPrizeBackorderRecord = {
      ...bo,
      status: 'FULFILLED',
      fulfilledAtMillis: params.nowMillis,
      fulfilledPrizeId: assigned.id,
      fulfilledMaskedCode: assigned.maskedCode,
      customerNotifiedAtMillis: params.nowMillis,
    };
    fulfilledById.set(bo.backorderId, updatedBackorder);

    const myPrizeDelivery: UserMyPrizeRecord = {
      prizeDeliveryId: bo.cardId,
      uid: bo.uid,
      cardId: bo.cardId,
      roundId: bo.roundId,
      prizeId: assigned.id,
      prizeProfile: assigned.prizeProfile,
      prizeCode: assigned.code,
      maskedCode: assigned.maskedCode,
      sourceGame: 'NITRO_CARDS',
      status: 'DELIVERED',
      awardedAtMillis: bo.createdAtMillis,
      deliveredAtMillis: params.nowMillis,
      acknowledgedAtMillis: null,
      fulfilledFromBackorder: true,
    };

    fulfilledItems.push({
      backorder: updatedBackorder,
      allocatedStockEntry: assigned,
      myPrizeDelivery,
      customerNotification: {
        notificationId: `notif_prize_${bo.cardId}`,
        uid: bo.uid,
        userName: bo.userName,
        userPhone: bo.userPhone,
        titleAr: NITRO_CARDS_RESTOCK_NOTIFICATION_TITLE_AR,
        messageAr: buildRestockCustomerNotificationAr({
          prizeProfile: assigned.prizeProfile,
          maskedCode: assigned.maskedCode,
        }),
        createdAtMillis: params.nowMillis,
        cardId: bo.cardId,
        roundId: bo.roundId,
      },
    });
  }

  const nextBackorders = params.backorders.map(
    (b) => fulfilledById.get(b.backorderId) ?? b
  );
  const remainingPendingCount = nextBackorders.filter(
    (b) => b.status === 'PENDING_STOCK'
  ).length;
  const availableLeft = workingStock.filter((s) => s.status === 'AVAILABLE').length;

  return {
    fulfilledItems,
    nextBackorders,
    nextStock: workingStock,
    remainingPendingCount,
    shouldResolveStockOutAlerts: remainingPendingCount === 0 && availableLeft > 0,
  };
}

// ====================== OFFLINE SAFETY & RECONNECT RECONCILIATION ======================

/**
 * Offline guard: when the device has no network connection, NEVER show an unconfirmed win.
 * Instead queues a deterministic idempotent pending reveal operation so reconnect can recover or replay safely.
 */
export function buildOfflineRevealPendingOp(params: {
  uid: string;
  roundId: string;
  cardId: string;
  requestId: string;
  nowMillis: number;
}): {
  canShowWinLocally: false;
  pendingOp: NitroCardPendingOp;
  messageAr: string;
} {
  return {
    canShowWinLocally: false,
    pendingOp: {
      requestId: params.requestId.trim(),
      uid: params.uid.trim(),
      kind: 'REVEAL_CARD',
      roundId: params.roundId.trim(),
      cardId: params.cardId.trim(),
      createdAtMillis: params.nowMillis,
      status: 'QUEUED_OFFLINE',
      attemptsCount: 0,
      lastErrorAr: null,
    },
    messageAr: NITRO_CARDS_OFFLINE_BLOCKED_MESSAGE_AR,
  };
}

/**
 * Reconciles queued offline operations against the authoritative server round state upon reconnect.
 * - If a card was ALREADY revealed on the server (e.g., connection dropped after commit before response arrived),
 *   marks the pending op as `CONFIRMED` without re-sending (preventing any duplicate attempt deduction!).
 * - Otherwise marks the op eligible for idempotent replay using its original `requestId`.
 */
export function reconcilePendingOpsWithServerRound(params: {
  pendingOps: NitroCardPendingOp[];
  serverRound: NitroScratchRoundPublicState | null;
}): {
  alreadyConfirmedOps: NitroCardPendingOp[];
  opsToReplay: NitroCardPendingOp[];
  recoveredRevealedCards: NitroScratchCardPublicView[];
} {
  const revealedCardMap = new Map<string, NitroScratchCardPublicView>();
  if (params.serverRound) {
    for (const c of params.serverRound.cards) {
      if (c.status === 'REVEALED') {
        revealedCardMap.set(c.cardId, c);
      }
    }
  }

  const alreadyConfirmedOps: NitroCardPendingOp[] = [];
  const opsToReplay: NitroCardPendingOp[] = [];
  const recoveredRevealedCards: NitroScratchCardPublicView[] = [];

  for (const op of params.pendingOps) {
    if (op.status === 'CONFIRMED' || op.status === 'CONFLICT_RESOLVED') {
      continue;
    }
    if (op.kind === 'REVEAL_CARD' && op.cardId && revealedCardMap.has(op.cardId)) {
      alreadyConfirmedOps.push({
        ...op,
        status: 'CONFIRMED',
        lastErrorAr: null,
      });
      const recovered = revealedCardMap.get(op.cardId);
      if (recovered) {
        recoveredRevealedCards.push(recovered);
      }
      continue;
    }
    if (
      op.kind === 'CREATE_ROUND' &&
      params.serverRound &&
      params.serverRound.status === 'ACTIVE'
    ) {
      alreadyConfirmedOps.push({
        ...op,
        status: 'CONFIRMED',
        lastErrorAr: null,
      });
      continue;
    }
    opsToReplay.push(op);
  }

  return {
    alreadyConfirmedOps,
    opsToReplay,
    recoveredRevealedCards,
  };
}
