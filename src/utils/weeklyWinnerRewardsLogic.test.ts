import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPublicWeeklyWinnerShowcase,
  buildWeeklyDeliveryId,
  DEFAULT_WEEKLY_WINNER_REWARD_CONFIG,
  maskWeeklyPrizeCode,
  normalizeWeeklyPrizeCode,
  parseBulkWeeklyPrizeCodes,
  planWeeklyWinnerPrizeAllocations,
  shouldDisplayWeeklyWinnerOnHome,
} from './weeklyWinnerRewardsLogic';
import type {
  WeeklyPrizeCodeRecord,
  WeeklyTopConsumerArchiveRecord,
  WeeklyWinnerDeliveryRecord,
} from '../types/nitroFeatures';

function makeArchive(
  weekId: string,
  winners: Array<{ uid: string; name: string; bytes: number }>
): WeeklyTopConsumerArchiveRecord {
  return {
    weekId,
    startYmd: weekId,
    endYmd: '2026-04-17',
    startAtMillis: 1_775_854_800_000,
    endAtMillis: 1_776_459_599_999,
    status: 'FINALIZED',
    finalizedAtMillis: 1_776_460_000_000,
    totalWeeklyBytes: winners.reduce((s, w) => s + w.bytes, 0),
    totalWeeklyDownloadBytes: 0,
    totalWeeklyUploadBytes: 0,
    hasSeparateDlUl: false,
    activeConsumersCount: winners.length,
    isJointTie: winners.length > 1,
    winners: winners.map((w) => ({
      uid: w.uid,
      customerName: w.name,
      primaryVoucherCode: 'SECRET-CARD-9999',
      primaryMaskedVoucher: '****9999',
      totalBytes: w.bytes,
      downloadBytes: 0,
      uploadBytes: 0,
      hasSeparateDlUl: false,
      percentOfTotal: 50,
      lastActivityAtMillis: 1_776_400_000_000,
    })),
    top10: [],
    correctionLogs: [],
  };
}

function makePrizeCode(
  id: string,
  code: string,
  createdAtMillis: number,
  status: 'AVAILABLE' | 'SENT' | 'DISABLED' = 'AVAILABLE'
): WeeklyPrizeCodeRecord {
  return {
    id,
    code,
    codeHash: `hash_${code}`,
    maskedCode: maskWeeklyPrizeCode(code),
    label: 'كرت 5 جيجا',
    status,
    createdAtMillis,
  };
}

test('normalizeWeeklyPrizeCode & parseBulkWeeklyPrizeCodes clean Arabic digits, trim spaces, and dedupe', () => {
  assert.equal(normalizeWeeklyPrizeCode('  ١٢٣٤ ٥٦٧٨  '), '12345678');
  assert.equal(maskWeeklyPrizeCode('NITRO9988'), '*****9988');

  const existing = new Set(['EXISTING-1111']);
  const parsed = parseBulkWeeklyPrizeCodes(
    '١٢٣٤٥٦٧٨\nabc-9999\n12345678\nEXISTING-1111\n12\nBAD CODE!!',
    existing
  );
  assert.deepEqual(parsed.validCodes, ['12345678', 'ABC-9999']);
  assert.equal(parsed.duplicateCount, 2); // second 12345678 + EXISTING-1111
  assert.deepEqual(parsed.invalidLines, ['12', 'BAD CODE!!']);
});

test('buildPublicWeeklyWinnerShowcase strips sensitive fields and respects visibility flag', () => {
  const archive = makeArchive('2026-04-11', [
    { uid: 'u1', name: 'سالم العامري', bytes: 3 * 1024 * 1024 * 1024 },
  ]);
  const visible = buildPublicWeeklyWinnerShowcase({
    latestFinalizedArchive: archive,
    isVisible: true,
    actorUid: 'mt_admin',
    nowMillis: 1_776_500_000_000,
  });
  assert.equal(shouldDisplayWeeklyWinnerOnHome(visible), true);
  assert.equal(visible.winners.length, 1);
  assert.equal(visible.winners[0].customerName, 'سالم العامري');
  assert.equal('uid' in visible.winners[0], false);
  assert.equal('primaryVoucherCode' in visible.winners[0], false);

  const hidden = buildPublicWeeklyWinnerShowcase({
    latestFinalizedArchive: archive,
    isVisible: false,
  });
  assert.equal(shouldDisplayWeeklyWinnerOnHome(hidden), false);

  const empty = buildPublicWeeklyWinnerShowcase({
    latestFinalizedArchive: null,
    isVisible: true,
  });
  assert.equal(shouldDisplayWeeklyWinnerOnHome(empty), false);
});

test('planWeeklyWinnerPrizeAllocations allocates FIFO, blocks duplicates, and handles joint ties + out-of-stock', () => {
  const archive = makeArchive('2026-04-11', [
    { uid: 'u1', name: 'سالم', bytes: 2_000_000_000 },
    { uid: 'u2', name: 'ماجد', bytes: 2_000_000_000 },
  ]);
  const codes = [
    makePrizeCode('c2', 'PRIZE-NEW-2', 2000, 'AVAILABLE'),
    makePrizeCode('c1', 'PRIZE-OLD-1', 1000, 'AVAILABLE'),
    makePrizeCode('c0', 'PRIZE-USED-0', 500, 'SENT'),
  ];

  // Auto-send disabled -> allocates nothing unless manual override
  const disabledPlan = planWeeklyWinnerPrizeAllocations({
    archive,
    existingDeliveries: [],
    prizeCodes: codes,
    rewardConfig: { ...DEFAULT_WEEKLY_WINNER_REWARD_CONFIG, autoSendEnabled: false },
    actorUid: 'mt_admin',
  });
  assert.equal(disabledPlan.allocations.length, 0);

  // Auto-send enabled with 2 codes for 2 joint winners -> FIFO oldest first
  const tiePlan = planWeeklyWinnerPrizeAllocations({
    archive,
    existingDeliveries: [],
    prizeCodes: codes,
    rewardConfig: { ...DEFAULT_WEEKLY_WINNER_REWARD_CONFIG, autoSendEnabled: true },
    actorUid: 'mt_admin',
    nowMillis: 5000,
  });
  assert.equal(tiePlan.allocations.length, 2);
  assert.equal(tiePlan.outOfStockWinners.length, 0);
  assert.equal(tiePlan.allocations[0].winner.uid, 'u1');
  assert.equal(tiePlan.allocations[0].prizeCodeRecord.code, 'PRIZE-OLD-1');
  assert.equal(tiePlan.allocations[0].deliveryRecord.deliveryId, buildWeeklyDeliveryId('2026-04-11', 'u1'));
  assert.equal(tiePlan.allocations[1].winner.uid, 'u2');
  assert.equal(tiePlan.allocations[1].prizeCodeRecord.code, 'PRIZE-NEW-2');
  assert.ok(tiePlan.allocations[0].chatMessageText.includes('PRIZE-OLD-1'));

  // Idempotency: re-running with u1 already delivered & only 0 available codes left -> u1 skipped, u2 out-of-stock
  const existingDeliveries: WeeklyWinnerDeliveryRecord[] = [
    tiePlan.allocations[0].deliveryRecord,
  ];
  const retryPlan = planWeeklyWinnerPrizeAllocations({
    archive,
    existingDeliveries,
    prizeCodes: [tiePlan.allocations[0].updatedPrizeCodeRecord],
    rewardConfig: { ...DEFAULT_WEEKLY_WINNER_REWARD_CONFIG, autoSendEnabled: true },
    actorUid: 'mt_admin',
  });
  assert.deepEqual(retryPlan.alreadyDeliveredUids, ['u1']);
  assert.equal(retryPlan.allocations.length, 0);
  assert.equal(retryPlan.outOfStockWinners.length, 1);
  assert.equal(retryPlan.outOfStockWinners[0].uid, 'u2');
});
