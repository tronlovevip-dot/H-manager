import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  NitroPrizeBackorderRecord,
  PrizeVoucherRecord,
  WheelGovernanceConfig,
} from '../types/nitroFeatures';
import { allocateWheelPrizeAtomically } from './adminHubLogic';
import {
  BASIS_POINTS_TOTAL,
  buildNitroProbabilityTable,
  buildOfflineRevealPendingOp,
  buildPublicRoundState,
  createSixCardBatch,
  evaluateCardRevealTransition,
  evaluateRollAgainstProbabilityTable,
  fulfillPendingBackordersOnRestock,
  NITRO_CARDS_OUT_OF_STOCK_CUSTOMER_MESSAGE_AR,
  NITRO_CARDS_PER_ROUND,
  reconcilePendingOpsWithServerRound,
  validateCanCreateSixCardBatch,
  type PlainPrizeStockEntry,
} from './nitroCardsEngine';

const sampleGovernance: WheelGovernanceConfig = {
  oddsMode: 'CUSTOM',
  unifiedRatePercent: 25,
  selectedPrizeTierIds: ['tier-1g', 'tier-5g'],
  cardTierRules: [],
  prizeOddsRules: [
    { tierId: 'tier-1g', prizeProfile: 'كرت 1 جيجا', probabilityPercent: 20, enabled: true },
    { tierId: 'tier-5g', prizeProfile: 'كرت 5 جيجا', probabilityPercent: 10, enabled: true },
  ],
  updatedByUid: 'mt-admin',
  updatedAtMillis: 1_700_000_000_000,
};

function makeDeterministicRound(rollsBp: number[], uid = 'user_1', roundId = 'rnd_001') {
  let cursor = 0;
  return createSixCardBatch({
    uid,
    roundId,
    governance: sampleGovernance,
    nowMillis: 1_700_000_000_000,
    nextRandomBasisPoints: () => {
      const val = rollsBp[cursor % rollsBp.length];
      cursor += 1;
      return val;
    },
    createCardId: (rId, idx) => `nc_${rId}_${idx}`,
  });
}

test('1. إنشاء مجموعة من 6 بطاقات فريدة ومرتبطة بالعميل والجولة مع إخفاء كامل للنتائج قبل الكشف', () => {
  const batch = makeDeterministicRound([100, 2500, 5000, 8000, 50, 9999]);

  assert.equal(batch.sealedCards.length, NITRO_CARDS_PER_ROUND);
  assert.equal(batch.uid, 'user_1');
  assert.equal(batch.roundId, 'rnd_001');

  const uniqueIds = new Set(batch.sealedCards.map((c) => c.cardId));
  assert.equal(uniqueIds.size, 6, 'يجب أن تكون جميع معرفات البطاقات الست فريدة');
  assert.ok(Object.isFrozen(batch.sealedCards), 'يجب منع تعديل نتائج المجموعة بعد إنشائها');
  assert.ok(
    batch.sealedCards.every((c) => c.uid === 'user_1' && c.roundId === 'rnd_001' && Object.isFrozen(c))
  );

  // Zero-leakage assertion: client public view MUST NOT contain outcome, isWinner, prizeId, or prizeCode for HIDDEN cards
  const publicState = buildPublicRoundState({ round: batch, remainingAttempts: 6 });
  assert.equal(publicState.cards.length, 6);
  assert.equal(publicState.revealedCount, 0);
  assert.equal(publicState.allSixRevealed, false);
  assert.equal(publicState.showLoadMoreButton, false);

  for (const card of publicState.cards) {
    assert.equal(card.status, 'HIDDEN');
    assert.deepEqual(Object.keys(card).sort(), ['cardId', 'cardIndex', 'status']);
    assert.equal('isWinner' in card, false);
    assert.equal('outcome' in card, false);
    assert.equal('prizeCode' in card, false);
    assert.equal('prizeId' in card, false);
  }
});

test('2. كشف بطاقة يخصم محاولة واحدة فقط ويسجل جميع الحقول الموثوقة ويمنع إعادة الكشف أو الخصم المزدوج', () => {
  // Card 0 wins tier-1g (roll 500 < 2000), Card 1 loses (roll 7000 >= 3000)
  const batch = makeDeterministicRound([500, 7000, 8000, 9000, 4000, 6000]);
  const stock: PlainPrizeStockEntry[] = [
    {
      id: 'pv_1',
      code: 'NITRO-1111-AAAA',
      maskedCode: 'NI••••AA',
      prizeProfile: 'كرت 1 جيجا',
      status: 'AVAILABLE',
    },
    {
      id: 'pv_2',
      code: 'NITRO-2222-BBBB',
      maskedCode: 'NI••••BB',
      prizeProfile: 'كرت 1 جيجا',
      status: 'AVAILABLE',
    },
  ];

  const first = evaluateCardRevealTransition({
    round: batch,
    uid: 'user_1',
    userName: 'أحمد',
    cardId: 'nc_rnd_001_0',
    revealRequestId: 'req_card_0',
    remainingAttempts: 3,
    stock,
    nowMillis: 1_700_000_010_000,
  });

  assert.equal(first.ok, true);
  assert.equal(first.attemptDeducted, true);
  assert.equal(first.nextRemainingAttempts, 2);
  assert.ok(first.cardRecord);
  // Verify all required audit fields
  assert.equal(first.cardRecord.cardId, 'nc_rnd_001_0');
  assert.equal(first.cardRecord.roundId, 'rnd_001');
  assert.equal(first.cardRecord.uid, 'user_1');
  assert.equal(first.cardRecord.createdAtMillis, 1_700_000_000_000);
  assert.equal(first.cardRecord.revealedAtMillis, 1_700_000_010_000);
  assert.equal(first.cardRecord.outcome, 'WIN');
  assert.equal(first.cardRecord.isWinner, true);
  assert.equal(first.cardRecord.prizeId, 'pv_1');
  assert.equal(first.cardRecord.prizeCode, 'NITRO-1111-AAAA');
  assert.equal(first.cardRecord.attemptConsumed, true);
  assert.equal(first.myPrizeDelivery?.prizeCode, 'NITRO-1111-AAAA');
  assert.equal(first.nextStock[0].status, 'ASSIGNED');
  assert.equal(first.nextStock[0].assignedToCardId, 'nc_rnd_001_0');

  // Idempotent retry with SAME requestId -> returns confirmed result, deducts 0 attempts, consumes 0 extra stock
  const retrySameReq = evaluateCardRevealTransition({
    round: first.nextRound,
    uid: 'user_1',
    cardId: 'nc_rnd_001_0',
    revealRequestId: 'req_card_0',
    remainingAttempts: first.nextRemainingAttempts,
    stock: first.nextStock,
    nowMillis: 1_700_000_011_000,
  });
  assert.equal(retrySameReq.ok, true);
  assert.equal(retrySameReq.idempotentReplay, true);
  assert.equal(retrySameReq.attemptDeducted, false);
  assert.equal(retrySameReq.nextRemainingAttempts, 2);
  assert.equal(retrySameReq.nextStock[1].status, 'AVAILABLE');

  // Re-reveal attempt with DIFFERENT requestId -> strictly blocked!
  const reReveal = evaluateCardRevealTransition({
    round: first.nextRound,
    uid: 'user_1',
    cardId: 'nc_rnd_001_0',
    revealRequestId: 'req_card_0_replay_cheat',
    remainingAttempts: first.nextRemainingAttempts,
    stock: first.nextStock,
    nowMillis: 1_700_000_012_000,
  });
  assert.equal(reReveal.ok, false);
  assert.equal(reReveal.errorCode, 'CARD_ALREADY_REVEALED');
  assert.equal(reReveal.attemptDeducted, false);
  assert.equal(reReveal.nextRemainingAttempts, 2);
});

test('3. منع تجاوز رصيد المحاولات وتفعيل «عرض المزيد» فقط بعد كشف البطاقات الست وتوفر محاولة واحدة على الأقل', () => {
  const batch = makeDeterministicRound([5000, 6000, 7000, 8000, 9000, 9500]);

  // Cannot reveal with 0 attempts
  const zeroTry = evaluateCardRevealTransition({
    round: batch,
    uid: 'user_1',
    cardId: 'nc_rnd_001_0',
    revealRequestId: 'req_zero',
    remainingAttempts: 0,
    stock: [],
    nowMillis: 1_700_000_001_000,
  });
  assert.equal(zeroTry.ok, false);
  assert.equal(zeroTry.errorCode, 'NO_ATTEMPTS_REMAINING');
  assert.equal(zeroTry.publicState.outOfAttempts, true);
  assert.equal(zeroTry.nextRemainingAttempts, 0);

  // Reveal all 6 cards using 6 attempts (leaves 0 attempts)
  let currentRound = batch;
  let attempts = 6;
  for (let i = 0; i < 6; i++) {
    const res = evaluateCardRevealTransition({
      round: currentRound,
      uid: 'user_1',
      cardId: `nc_rnd_001_${i}`,
      revealRequestId: `req_${i}`,
      remainingAttempts: attempts,
      stock: [],
      nowMillis: 1_700_000_001_000 + i * 1000,
    });
    assert.equal(res.ok, true);
    currentRound = res.nextRound;
    attempts = res.nextRemainingAttempts;

    if (i < 5) {
      assert.equal(res.publicState.showLoadMoreButton, false);
      const canNew = validateCanCreateSixCardBatch({
        activeRound: currentRound,
        remainingAttempts: attempts,
      });
      assert.equal(canNew.allowed, false);
      assert.equal(canNew.reasonCode, 'ACTIVE_ROUND_INCOMPLETE');
    }
  }

  assert.equal(attempts, 0);
  const completedZeroAttempts = buildPublicRoundState({
    round: currentRound,
    remainingAttempts: 0,
  });
  assert.equal(completedZeroAttempts.allSixRevealed, true);
  assert.equal(completedZeroAttempts.showLoadMoreButton, true);
  assert.equal(completedZeroAttempts.canLoadMore, false);
  assert.equal(completedZeroAttempts.outOfAttempts, true);

  const blockedNewBatch = validateCanCreateSixCardBatch({
    activeRound: currentRound,
    remainingAttempts: 0,
  });
  assert.equal(blockedNewBatch.allowed, false);
  assert.equal(blockedNewBatch.reasonCode, 'NO_ATTEMPTS');

  // Once user earns >= 1 attempt (e.g., via ad reward), new 6-card batch is allowed
  const allowedNewBatch = validateCanCreateSixCardBatch({
    activeRound: currentRound,
    remainingAttempts: 1,
  });
  assert.equal(allowedNewBatch.allowed, true);
  const completedWithOneAttempt = buildPublicRoundState({
    round: currentRound,
    remainingAttempts: 1,
  });
  assert.equal(completedWithOneAttempt.canLoadMore, true);
});

test('4. محرك الاحتمالات: مجموع احتمالات الفوز وعدم الفوز يساوي 100% دائماً مع دعم CUSTOM و UNIFIED', () => {
  const customTable = buildNitroProbabilityTable(sampleGovernance);
  assert.equal(customTable.totalBasisPoints, BASIS_POINTS_TOTAL);
  assert.equal(customTable.totalWinBasisPoints + customTable.lossBasisPoints, 10_000);
  assert.equal(customTable.totalWinPercent, 30);
  assert.equal(customTable.lossPercent, 70);

  // Boundary mapping check
  assert.equal(evaluateRollAgainstProbabilityTable(customTable, 0).prizeProfile, 'كرت 1 جيجا');
  assert.equal(evaluateRollAgainstProbabilityTable(customTable, 1999).prizeProfile, 'كرت 1 جيجا');
  assert.equal(evaluateRollAgainstProbabilityTable(customTable, 2000).prizeProfile, 'كرت 5 جيجا');
  assert.equal(evaluateRollAgainstProbabilityTable(customTable, 2999).prizeProfile, 'كرت 5 جيجا');
  assert.equal(evaluateRollAgainstProbabilityTable(customTable, 3000).isWinner, false);
  assert.equal(evaluateRollAgainstProbabilityTable(customTable, 9999).isWinner, false);

  // UNIFIED mode scaling check
  const unifiedTable = buildNitroProbabilityTable({
    ...sampleGovernance,
    oddsMode: 'UNIFIED',
    unifiedRatePercent: 15,
  });
  assert.equal(unifiedTable.totalWinBasisPoints + unifiedTable.lossBasisPoints, 10_000);
  assert.equal(unifiedTable.totalWinPercent, 15);
  assert.equal(unifiedTable.lossPercent, 85);

  // Overflow (>100%) clamping check
  const overflowTable = buildNitroProbabilityTable({
    ...sampleGovernance,
    prizeOddsRules: [
      { tierId: 'a', prizeProfile: 'A', probabilityPercent: 80, enabled: true },
      { tierId: 'b', prizeProfile: 'B', probabilityPercent: 60, enabled: true },
    ],
  });
  const segSum = overflowTable.segments.reduce((acc, s) => acc + s.basisPoints, 0);
  assert.equal(segSum, 10_000);
  assert.equal(overflowTable.lossBasisPoints, 0);
});

test('5. نفاد مخزون الأكواد: منع الأكواد الوهمية + رسالة العميل + تنبيه المدير + التسليم التلقائي FIFO لصندوق جوائزي ورسالة إشعار عند التزويد', () => {
  // Two customers win while inventory is empty!
  const roundA = makeDeterministicRound([100, 9000, 9000, 9000, 9000, 9000], 'user_A', 'rnd_A');
  const roundB = makeDeterministicRound([2100, 9000, 9000, 9000, 9000, 9000], 'user_B', 'rnd_B');

  const resA = evaluateCardRevealTransition({
    round: roundA,
    uid: 'user_A',
    userName: 'سالم',
    userPhone: '771111111',
    cardId: 'nc_rnd_A_0',
    revealRequestId: 'req_A',
    remainingAttempts: 2,
    stock: [], // EMPTY STOCK
    existingPendingBackordersCount: 0,
    nowMillis: 1_700_000_100_000,
  });

  assert.equal(resA.ok, true);
  assert.equal(resA.cardRecord?.isWinner, true);
  assert.equal(resA.cardRecord?.outcome, 'PENDING_STOCK');
  assert.equal(resA.cardRecord?.prizeCode, null, 'ممنوع إصدار كود وهمي عند نفاد المخزون');
  assert.equal(resA.myPrizeDelivery, null);
  assert.equal(resA.messageAr, NITRO_CARDS_OUT_OF_STOCK_CUSTOMER_MESSAGE_AR);
  assert.ok(resA.backorderCreated);
  assert.equal(resA.backorderCreated.status, 'PENDING_STOCK');
  assert.ok(resA.adminStockOutAlert);
  assert.equal(resA.adminStockOutAlert.type, 'PRIZE_STOCK_DEPLETED');
  assert.equal(resA.adminStockOutAlert.resolved, false);

  const resB = evaluateCardRevealTransition({
    round: roundB,
    uid: 'user_B',
    userName: 'خالد',
    userPhone: '772222222',
    cardId: 'nc_rnd_B_0',
    revealRequestId: 'req_B',
    remainingAttempts: 2,
    stock: [],
    existingPendingBackordersCount: 1,
    nowMillis: 1_700_000_200_000,
  });
  assert.ok(resB.backorderCreated);

  const backorders: NitroPrizeBackorderRecord[] = [
    resB.backorderCreated, // intentionally unsorted to prove FIFO ordering by createdAtMillis!
    resA.backorderCreated,
  ];

  // Admin restocks 1 code first -> MUST go to oldest winner (user_A) ONLY!
  const partialRestock = fulfillPendingBackordersOnRestock({
    backorders,
    stock: [
      {
        id: 'pv_new_1',
        code: 'REAL-CODE-001',
        maskedCode: 'RE••••01',
        prizeProfile: 'كرت 1 جيجا',
        status: 'AVAILABLE',
      },
    ],
    nowMillis: 1_700_000_500_000,
  });

  assert.equal(partialRestock.fulfilledItems.length, 1);
  assert.equal(partialRestock.fulfilledItems[0].backorder.uid, 'user_A');
  assert.equal(partialRestock.fulfilledItems[0].myPrizeDelivery.prizeCode, 'REAL-CODE-001');
  assert.equal(partialRestock.fulfilledItems[0].myPrizeDelivery.fulfilledFromBackorder, true);
  assert.ok(
    partialRestock.fulfilledItems[0].customerNotification.messageAr.includes('صندوق جوائزي')
  );
  assert.equal(partialRestock.remainingPendingCount, 1);
  assert.equal(partialRestock.shouldResolveStockOutAlerts, false);

  // Admin adds 2 more codes -> fulfills user_B and leaves 1 AVAILABLE -> resolves stock-out alerts!
  const fullRestock = fulfillPendingBackordersOnRestock({
    backorders: partialRestock.nextBackorders,
    stock: [
      ...partialRestock.nextStock,
      {
        id: 'pv_new_2',
        code: 'REAL-CODE-002',
        maskedCode: 'RE••••02',
        prizeProfile: 'كرت 5 جيجا',
        status: 'AVAILABLE',
      },
      {
        id: 'pv_new_3',
        code: 'REAL-CODE-003',
        maskedCode: 'RE••••03',
        prizeProfile: 'كرت 1 جيجا',
        status: 'AVAILABLE',
      },
    ],
    nowMillis: 1_700_000_600_000,
  });

  assert.equal(fullRestock.fulfilledItems.length, 1);
  assert.equal(fullRestock.fulfilledItems[0].backorder.uid, 'user_B');
  assert.equal(fullRestock.fulfilledItems[0].myPrizeDelivery.prizeCode, 'REAL-CODE-002');
  assert.equal(fullRestock.remainingPendingCount, 0);
  assert.equal(fullRestock.shouldResolveStockOutAlerts, true);
  // Ensure REAL-CODE-001 was NEVER reused for user_B
  assert.notEqual(
    fullRestock.fulfilledItems[0].myPrizeDelivery.prizeCode,
    partialRestock.fulfilledItems[0].myPrizeDelivery.prizeCode
  );
});

test('6. منع تكرار تخصيص كود لنفس البطاقة في مخزون الإدارة المشفر (allocateWheelPrizeAtomically idempotency)', () => {
  const inventory: PrizeVoucherRecord[] = [
    {
      id: 'pv_10',
      encryptedCode: 'enc_10',
      codeHash: 'hash_10',
      maskedCode: '10•••10',
      prizeProfile: 'كرت 1 جيجا',
      status: 'AVAILABLE',
      createdAtMillis: 1000,
    },
    {
      id: 'pv_11',
      encryptedCode: 'enc_11',
      codeHash: 'hash_11',
      maskedCode: '11•••11',
      prizeProfile: 'كرت 1 جيجا',
      status: 'AVAILABLE',
      createdAtMillis: 2000,
    },
  ];

  const first = allocateWheelPrizeAtomically({
    inventory,
    winnerUid: 'u1',
    winnerName: 'أحمد',
    winRecordId: 'nc_rnd_1_0',
    nowMillis: 5000,
  });
  assert.equal(first.allocated?.id, 'pv_10');

  const duplicateCall = allocateWheelPrizeAtomically({
    inventory: first.inventory,
    winnerUid: 'u1',
    winnerName: 'أحمد',
    winRecordId: 'nc_rnd_1_0',
    nowMillis: 6000,
  });
  assert.equal(duplicateCall.allocated?.id, 'pv_10', 'يجب إرجاع نفس الكود دون سحب كود ثانٍ');
  assert.equal(
    duplicateCall.inventory.filter((p) => p.status === 'AVAILABLE').length,
    1
  );
});

test('7. انقطاع الإنترنت والاستعادة عند عودة الاتصال: منع الفوز الوهمي محلياً واستعادة النتيجة المؤكدة دون خصم مزدوج', () => {
  const offlineGuard = buildOfflineRevealPendingOp({
    uid: 'user_1',
    roundId: 'rnd_001',
    cardId: 'nc_rnd_001_0',
    requestId: 'rev_nc_rnd_001_0',
    nowMillis: 1_700_000_000_000,
  });

  assert.equal(offlineGuard.canShowWinLocally, false, 'ممنوع إظهار فوز غير مؤكد بدون إنترنت');
  assert.equal(offlineGuard.pendingOp.status, 'QUEUED_OFFLINE');

  // Suppose card 0 actually succeeded on server right before network dropped, while card 1 never reached server
  const batch = makeDeterministicRound([100, 9000, 9000, 9000, 9000, 9000]);
  const committedCard0 = evaluateCardRevealTransition({
    round: batch,
    uid: 'user_1',
    cardId: 'nc_rnd_001_0',
    revealRequestId: 'rev_nc_rnd_001_0',
    remainingAttempts: 5,
    stock: [
      {
        id: 'pv_1',
        code: 'RECOVERED-777',
        maskedCode: 'RE••••77',
        prizeProfile: 'كرت 1 جيجا',
        status: 'AVAILABLE',
      },
    ],
    nowMillis: 1_700_000_000_500,
  });

  const pendingOpCard1 = buildOfflineRevealPendingOp({
    uid: 'user_1',
    roundId: 'rnd_001',
    cardId: 'nc_rnd_001_1',
    requestId: 'rev_nc_rnd_001_1',
    nowMillis: 1_700_000_001_000,
  }).pendingOp;

  const reconciled = reconcilePendingOpsWithServerRound({
    pendingOps: [offlineGuard.pendingOp, pendingOpCard1],
    serverRound: committedCard0.publicState,
  });

  assert.equal(reconciled.alreadyConfirmedOps.length, 1);
  assert.equal(reconciled.alreadyConfirmedOps[0].cardId, 'nc_rnd_001_0');
  assert.equal(reconciled.alreadyConfirmedOps[0].status, 'CONFIRMED');
  assert.equal(reconciled.recoveredRevealedCards.length, 1);
  assert.equal(
    reconciled.recoveredRevealedCards[0].status === 'REVEALED'
      ? reconciled.recoveredRevealedCards[0].prizeCode
      : null,
    'RECOVERED-777'
  );
  assert.equal(reconciled.opsToReplay.length, 1);
  assert.equal(reconciled.opsToReplay[0].cardId, 'nc_rnd_001_1');
});
