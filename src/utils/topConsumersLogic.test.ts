import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ADEN_TZ_OFFSET_MS,
  applyAuditedArchiveCorrection,
  buildRolloverWeeklyCompetitionReset,
  buildWeeklyArchiveRecord,
  buildWeeklyCompetitionResetBaseline,
  computeWeeklyTopConsumers,
  detectFinalizedArchiveDiscrepancy,
  formatAdenDateYmdFromMillis,
  formatDataVolumeMbGb,
  getAdenWeekWindowForMillis,
  getAdenWeekWindowForYmd,
  isWeekEnded,
  listEndedWeekWindowsWithData,
  mergeWeeklyArchives,
} from './topConsumersLogic';
import type {
  AdminCustomerRecord,
  CustomerVoucherUsageRecord,
} from '../types/nitroFeatures';

function adenMillis(ymd: string, hour = 12, minute = 0, second = 0): number {
  const [y, m, d] = ymd.split('-').map(Number);
  return Date.UTC(y, m - 1, d, hour, minute, second, 0) - ADEN_TZ_OFFSET_MS;
}

function makeCustomer(
  uid: string,
  fullName: string,
  overrides: Partial<AdminCustomerRecord> = {}
): AdminCustomerRecord {
  return {
    uid,
    fullName,
    email: `${uid}@example.com`,
    phone: '771234567',
    role: 'user',
    isDeleted: false,
    remainingAttempts: 3,
    totalAttempts: 3,
    activeVoucher: '—',
    bytesUsedTotal: 0,
    remainBytesTotal: 0,
    sessionTimeLeft: '—',
    dailyRecords: [],
    createdAtMillis: 1700000000000,
    ...overrides,
  };
}

function makeUsage(
  uid: string,
  voucherCode: string,
  dailyBreakdown: CustomerVoucherUsageRecord['dailyBreakdown'],
  overrides: Partial<CustomerVoucherUsageRecord> = {}
): CustomerVoucherUsageRecord {
  const sumBytes = Object.values(dailyBreakdown ?? {}).reduce(
    (s, d) => s + d.bytesUsed,
    0
  );
  const sumDl = Object.values(dailyBreakdown ?? {}).reduce(
    (s, d) => s + (d.dl ?? 0),
    0
  );
  const sumUl = Object.values(dailyBreakdown ?? {}).reduce(
    (s, d) => s + (d.ul ?? 0),
    0
  );
  return {
    id: `${uid}__${voucherCode}`,
    uid,
    voucherCode,
    maskedCode: `•••• ${voucherCode.slice(-4)}`,
    packageName: 'باقة نيترو',
    speedProfile: '2M',
    status: 'ACTIVE',
    bytesUsed: sumBytes,
    downloadBytes: sumDl,
    uploadBytes: sumUl,
    secondsUsed: 3600,
    remainBytes: 500_000_000,
    sessionsCount: 1,
    firstLoginAtMillis: 1700000000000,
    lastUsedAtMillis: 1700000000000,
    dailyBreakdown,
    ...overrides,
  };
}

test('formatDataVolumeMbGb automatically picks MB and GB cleanly', () => {
  assert.equal(formatDataVolumeMbGb(0), '0 MB');
  assert.equal(formatDataVolumeMbGb(512 * 1024), '0.50 MB');
  assert.equal(formatDataVolumeMbGb(50 * 1024 * 1024), '50.00 MB');
  assert.equal(formatDataVolumeMbGb(500 * 1024 * 1024), '500.0 MB');
  assert.equal(formatDataVolumeMbGb(2.5 * 1024 * 1024 * 1024), '2.50 GB');
});

test('Asia/Aden Saturday->Friday week boundaries and rollover work across midnight boundary', () => {
  // 2026-12-05 is Saturday; 2026-12-11 is Friday
  const win = getAdenWeekWindowForYmd('2026-12-09'); // Wednesday
  assert.equal(win.weekId, '2026-12-05');
  assert.equal(win.startYmd, '2026-12-05');
  assert.equal(win.endYmd, '2026-12-11');

  // Friday 23:59:59 Asia/Aden stays inside 2026-12-05 week
  const friEnd = adenMillis('2026-12-11', 23, 59, 59);
  assert.equal(formatAdenDateYmdFromMillis(friEnd), '2026-12-11');
  assert.equal(getAdenWeekWindowForMillis(friEnd).weekId, '2026-12-05');
  assert.equal(isWeekEnded(win, friEnd), false);

  // Saturday 00:00:00 Asia/Aden rolls into next week 2026-12-12 and ends previous week
  const satStart = adenMillis('2026-12-12', 0, 0, 0);
  assert.equal(formatAdenDateYmdFromMillis(satStart), '2026-12-12');
  assert.equal(getAdenWeekWindowForMillis(satStart).weekId, '2026-12-12');
  assert.equal(isWeekEnded(win, satStart), true);
});

test('Scenario 1 & 3: Ranks Top 10 descending cleanly and selects #1 without randomness', () => {
  const win = getAdenWeekWindowForYmd('2026-12-06');
  const customers: AdminCustomerRecord[] = [];
  const usages: CustomerVoucherUsageRecord[] = [];

  for (let i = 1; i <= 12; i++) {
    const uid = `u${i}`;
    customers.push(makeCustomer(uid, `عميل ${i}`, { avatarData: i === 1 ? 'data:image/png;base64,AAA' : undefined }));
    const bytes = i * 100 * 1024 * 1024;
    usages.push(
      makeUsage(uid, `CRD100${i}`, {
        '2026-12-06': {
          bytesUsed: bytes,
          secondsUsed: 1200,
          dl: Math.floor(bytes * 0.8),
          ul: Math.floor(bytes * 0.2),
        },
      }, { lastUsedAtMillis: adenMillis('2026-12-06', 10 + (i % 10), 0) })
    );
  }
  // Admin account should NEVER win or rank in customer leaderboard
  customers.push(makeCustomer('admin_mt', 'المدير MT', { role: 'admin' }));
  usages.push(
    makeUsage('admin_mt', 'ADMIN999', {
      '2026-12-06': { bytesUsed: 99_000_000_000, secondsUsed: 5000, dl: 99_000_000_000, ul: 0 },
    })
  );

  const res = computeWeeklyTopConsumers({
    window: win,
    customers,
    customerVoucherUsages: usages,
  });

  assert.equal(res.activeConsumersCount, 12);
  assert.equal(res.top10.length, 10);
  assert.equal(res.top10[0].uid, 'u12');
  assert.equal(res.top10[0].rank, 1);
  assert.equal(res.top10[9].uid, 'u3');
  assert.equal(res.top10[9].rank, 10);
  assert.equal(res.winners.length, 1);
  assert.equal(res.winners[0].uid, 'u12');
  assert.equal(res.isJointTie, false);
  const sumPercent = res.top10.reduce((s, r) => s + r.percentOfTotal, 0);
  assert.ok(sumPercent > 90 && sumPercent <= 100);
});

test('Scenario 2: Aggregates multi-card usage per uid, deduplicates dailyRecords, prevents name-collision merge & cross-week bleed', () => {
  const win = getAdenWeekWindowForYmd('2026-12-06'); // 2026-12-05 .. 2026-12-11

  // Two distinct customers sharing the EXACT same fullName must NEVER merge!
  const custA = makeCustomer('uid_a', 'محمد علي', {
    dailyRecords: [
      // Duplicate record of Card1 on 2026-12-06 -> must take max(), NOT double count!
      { date: '2026-12-06', voucherCode: 'CARD1111', bytesUsed: 400_000_000, rxBytes: 350_000_000, txBytes: 50_000_000, secondsUsed: 500 },
      // Usage from PREVIOUS week -> must be excluded from 2026-12-05 week!
      { date: '2026-12-01', voucherCode: 'CARD1111', bytesUsed: 9_000_000_000, rxBytes: 9_000_000_000, txBytes: 0, secondsUsed: 9000 },
    ],
  });
  const custB = makeCustomer('uid_b', 'محمد علي');

  const usages: CustomerVoucherUsageRecord[] = [
    // uid_a uses two separate cards inside the week
    makeUsage('uid_a', 'CARD1111', {
      '2026-12-06': { bytesUsed: 500_000_000, secondsUsed: 800, dl: 420_000_000, ul: 80_000_000 },
      // Older week entry on same card (cumulative must NOT bleed into this week)
      '2026-11-29': { bytesUsed: 3_000_000_000, secondsUsed: 1800, dl: 2_800_000_000, ul: 200_000_000 },
    }, { lastUsedAtMillis: adenMillis('2026-12-06', 14, 0) }),
    makeUsage('uid_a', 'CARD2222', {
      '2026-12-08': { bytesUsed: 250_000_000, secondsUsed: 400, dl: 200_000_000, ul: 50_000_000 },
    }, { lastUsedAtMillis: adenMillis('2026-12-08', 18, 30) }),
    // uid_b has identical display name 'محمد علي'
    makeUsage('uid_b', 'CARD3333', {
      '2026-12-07': { bytesUsed: 300_000_000, secondsUsed: 300 }, // no dl/ul split -> hasSeparateDlUl=false
    }, { lastUsedAtMillis: adenMillis('2026-12-07', 11, 0) }),
  ];

  const res = computeWeeklyTopConsumers({
    window: win,
    customers: [custA, custB],
    customerVoucherUsages: usages,
  });

  assert.equal(res.activeConsumersCount, 2);
  const rowA = res.top10.find((r) => r.uid === 'uid_a')!;
  const rowB = res.top10.find((r) => r.uid === 'uid_b')!;
  assert.ok(rowA && rowB);
  assert.equal(rowA.totalBytes, 750_000_000); // 500M + 250M (400M duplicate NOT added; 9G/3G old week NOT included)
  assert.equal(rowA.linkedVouchersCount, 2);
  assert.equal(rowA.downloadBytes, 620_000_000);
  assert.equal(rowA.uploadBytes, 130_000_000);
  assert.equal(rowA.hasSeparateDlUl, true);

  assert.equal(rowB.totalBytes, 300_000_000);
  assert.equal(rowB.hasSeparateDlUl, false); // Does not fabricate DL/UL when absent
  assert.equal(res.winners[0].uid, 'uid_a');
});

test('Scenario 4: Exact tie at #1 produces joint winners deterministically without randomness', () => {
  const win = getAdenWeekWindowForYmd('2026-12-07');
  const customers = [
    makeCustomer('u1', 'سالم'),
    makeCustomer('u2', 'علي'),
    makeCustomer('u3', 'طارق'),
  ];
  const usages = [
    makeUsage('u1', 'V1', { '2026-12-07': { bytesUsed: 1_000_000_000, secondsUsed: 100 } }),
    makeUsage('u2', 'V2', { '2026-12-08': { bytesUsed: 1_000_000_000, secondsUsed: 100 } }),
    makeUsage('u3', 'V3', { '2026-12-08': { bytesUsed: 500_000_000, secondsUsed: 50 } }),
  ];

  const res = computeWeeklyTopConsumers({ window: win, customers, customerVoucherUsages: usages });
  assert.equal(res.isJointTie, true);
  assert.equal(res.winners.length, 2);
  assert.deepEqual(res.winners.map((w) => w.uid).sort(), ['u1', 'u2']);
});

test('Scenarios 5-9: Archive persistence, idempotency on restart/sync, multi-device merge, and audited late-offline correction', () => {
  const endedWin = getAdenWeekWindowForYmd('2026-11-30'); // 2026-11-28 .. 2026-12-04
  const nowAfterWeek = adenMillis('2026-12-10', 12, 0);
  assert.equal(isWeekEnded(endedWin, nowAfterWeek), true);

  const customers = [
    makeCustomer('u1', 'خالد'),
    makeCustomer('u2', 'نواف'),
  ];
  const initialUsages = [
    makeUsage('u1', 'K1', { '2026-12-01': { bytesUsed: 800_000_000, secondsUsed: 100 } }),
    makeUsage('u2', 'N1', { '2026-12-02': { bytesUsed: 600_000_000, secondsUsed: 100 } }),
  ];

  const endedList = listEndedWeekWindowsWithData({
    customerVoucherUsages: initialUsages,
    customers,
    nowMillis: nowAfterWeek,
  });
  assert.equal(endedList.length, 1);
  assert.equal(endedList[0].weekId, '2026-11-28');

  const computed1 = computeWeeklyTopConsumers({
    window: endedWin,
    customers,
    customerVoucherUsages: initialUsages,
  });
  const archivedLocked = buildWeeklyArchiveRecord({
    computed: computed1,
    status: 'FINALIZED',
    finalizedAtMillis: adenMillis('2026-12-05', 0, 5),
    updatedByUid: 'admin_1',
    updatedAtMillis: adenMillis('2026-12-05', 0, 5),
  });

  // Scenario 7 & 8: Idempotent merge does not duplicate weekId and preserves locked winner
  const duplicateMerged = mergeWeeklyArchives({
    localArchives: [archivedLocked],
    remoteArchives: [{ ...archivedLocked, finalizedAtMillis: adenMillis('2026-12-05', 0, 10) }],
  });
  assert.equal(duplicateMerged.length, 1);
  assert.equal(duplicateMerged[0].winners[0].uid, 'u1');

  // Scenario 9: Offline client reconnects days later with additional 500MB for u2 inside ended week
  const lateUsages = [
    initialUsages[0],
    makeUsage('u2', 'N1', {
      '2026-12-02': { bytesUsed: 600_000_000, secondsUsed: 100 },
      '2026-12-03': { bytesUsed: 500_000_000, secondsUsed: 100 },
    }),
  ];
  const recomputedLate = computeWeeklyTopConsumers({
    window: endedWin,
    customers,
    customerVoucherUsages: lateUsages,
  });

  // Check discrepancy detection (does not silently overwrite archivedLocked!)
  const disc = detectFinalizedArchiveDiscrepancy({
    archived: archivedLocked,
    recomputed: recomputedLate,
  });
  assert.equal(disc.hasDiscrepancy, true);
  assert.equal(disc.deltaBytes, 500_000_000);
  assert.deepEqual(disc.previousWinnerUids, ['u1']);
  assert.deepEqual(disc.liveWinnerUids, ['u2']);
  assert.equal(archivedLocked.winners[0].uid, 'u1'); // Unchanged!

  // Explicit audited correction logs full before/after audit trail
  const corrected = applyAuditedArchiveCorrection({
    archived: archivedLocked,
    recomputed: recomputedLate,
    actorUid: 'admin_mt',
    reason: 'مزامنة سجلات متأخرة بعد عودة الإنترنت لجهاز العميل نواف',
    correctedAtMillis: nowAfterWeek,
  });
  assert.equal(corrected.winners[0].uid, 'u2');
  assert.equal(corrected.correctionLogs.length, 1);
  assert.deepEqual(corrected.correctionLogs[0].previousWinnerUids, ['u1']);
  assert.deepEqual(corrected.correctionLogs[0].newWinnerUids, ['u2']);
  assert.equal(corrected.correctionLogs[0].previousTotalWeeklyBytes, 1_400_000_000);
  assert.equal(corrected.correctionLogs[0].newTotalWeeklyBytes, 1_900_000_000);
});

test('Scenario 10: Legacy TIMESTAMP_FALLBACK rejects prior-week cards so cumulative lifetime bytes never bleed into a new week', () => {
  const week2 = getAdenWeekWindowForYmd('2026-12-06'); // Sat 2026-12-05 .. Fri 2026-12-11
  const customers = [
    makeCustomer('u_old_card', 'صاحب كرت قديم'),
    makeCustomer('u_new_card', 'صاحب كرت أسبوعي جديد'),
  ];

  // u_old_card started in Week 1 (2026-12-01) and was still active in Week 2 without dailyBreakdown:
  // Its lifetime 5 GB must NOT be attributed to Week 2!
  const oldCardFallback: CustomerVoucherUsageRecord = {
    id: 'u_old_card__OLD111',
    uid: 'u_old_card',
    voucherCode: 'OLD111',
    maskedCode: '•••• 111',
    packageName: '4M/8M',
    speedProfile: '4M/8M',
    status: 'ACTIVE',
    bytesUsed: 5_000_000_000,
    downloadBytes: 4_500_000_000,
    uploadBytes: 500_000_000,
    secondsUsed: 36_000,
    remainBytes: 1_000_000_000,
    sessionsCount: 4,
    firstLoginAtMillis: adenMillis('2026-12-01', 10, 0),
    lastUsedAtMillis: adenMillis('2026-12-06', 14, 0),
  };

  // u_new_card first logged in during Week 2: its 300 MB belongs purely to Week 2
  const newCardFallback: CustomerVoucherUsageRecord = {
    id: 'u_new_card__NEW222',
    uid: 'u_new_card',
    voucherCode: 'NEW222',
    maskedCode: '•••• 222',
    packageName: '4M/8M',
    speedProfile: '4M/8M',
    status: 'ACTIVE',
    bytesUsed: 300_000_000,
    downloadBytes: 250_000_000,
    uploadBytes: 50_000_000,
    secondsUsed: 1800,
    remainBytes: 700_000_000,
    sessionsCount: 1,
    firstLoginAtMillis: adenMillis('2026-12-06', 11, 0),
    lastUsedAtMillis: adenMillis('2026-12-06', 13, 0),
  };

  const res = computeWeeklyTopConsumers({
    window: week2,
    customers,
    customerVoucherUsages: [oldCardFallback, newCardFallback],
  });

  assert.equal(res.activeConsumersCount, 1);
  assert.equal(res.winners.length, 1);
  assert.equal(res.winners[0].uid, 'u_new_card');
  assert.equal(res.totalWeeklyBytes, 300_000_000);
});

test('Scenario 11: Contestant-only reset after weekly winner announcement zeroes contestants to 0 MB without mutating customer records and counts only new post-reset usage', () => {
  const week1 = getAdenWeekWindowForYmd('2026-12-07'); // Sat 2026-12-05 .. Fri 2026-12-11
  const announceMillis = adenMillis('2026-12-07', 20, 0); // Monday 20:00 Aden

  const customers = [
    makeCustomer('u1', 'عمر', {
      bytesUsedTotal: 2_500_000_000,
      dailyRecords: [
        { date: '2026-12-06', voucherCode: 'V100', bytesUsed: 1_000_000_000, rxBytes: 850_000_000, txBytes: 150_000_000, secondsUsed: 3600 },
        { date: '2026-12-07', voucherCode: 'V100', bytesUsed: 500_000_000, rxBytes: 420_000_000, txBytes: 80_000_000, secondsUsed: 1800 },
      ],
    }),
    makeCustomer('u2', 'ماجد', {
      bytesUsedTotal: 1_200_000_000,
    }),
  ];

  const usagesBeforeReset: CustomerVoucherUsageRecord[] = [
    makeUsage('u1', 'V100', {
      '2026-12-06': { bytesUsed: 1_000_000_000, dl: 850_000_000, ul: 150_000_000, secondsUsed: 3600 },
      '2026-12-07': { bytesUsed: 500_000_000, dl: 420_000_000, ul: 80_000_000, secondsUsed: 1800 },
    }),
    makeUsage('u2', 'V200', {
      '2026-12-07': { bytesUsed: 700_000_000, dl: 600_000_000, ul: 100_000_000, secondsUsed: 2400 },
    }),
  ];

  // Before announcement: u1 leads with 1.5 GB, u2 has 700 MB
  const before = computeWeeklyTopConsumers({
    window: week1,
    customers,
    customerVoucherUsages: usagesBeforeReset,
  });
  assert.equal(before.winners[0].uid, 'u1');
  assert.equal(before.winners[0].totalBytes, 1_500_000_000);
  assert.equal(before.totalWeeklyBytes, 2_200_000_000);

  // Admin announces weekly winner & resets contestants ONLY
  const resetBaseline = buildWeeklyCompetitionResetBaseline({
    window: week1,
    customers,
    customerVoucherUsages: usagesBeforeReset,
    announcedWeekId: week1.weekId,
    resetAtMillis: announceMillis,
    previousResetRoundNumber: 0,
    actorUid: 'admin_mt',
  });

  // Immediately after announcement: ALL contestants are at 0 MB
  const rightAfterReset = computeWeeklyTopConsumers({
    window: week1,
    customers,
    customerVoucherUsages: usagesBeforeReset,
    competitionReset: resetBaseline,
  });
  assert.equal(rightAfterReset.activeConsumersCount, 0);
  assert.equal(rightAfterReset.totalWeeklyBytes, 0);
  assert.equal(rightAfterReset.top10.length, 0);
  assert.equal(rightAfterReset.winners.length, 0);

  // Customer personal lifetime totals & daily records remain 100% untouched!
  assert.equal(customers[0].bytesUsedTotal, 2_500_000_000);
  assert.equal(customers[0].dailyRecords?.length, 2);
  assert.equal(usagesBeforeReset[0].bytesUsed, 1_500_000_000);

  // Later on the same day (2026-12-07) u1 consumes +120 MB (100 DL / 20 UL),
  // and on the next day (2026-12-08) u2 consumes 250 MB (200 DL / 50 UL).
  const usagesAfterNewTraffic: CustomerVoucherUsageRecord[] = [
    makeUsage('u1', 'V100', {
      '2026-12-06': { bytesUsed: 1_000_000_000, dl: 850_000_000, ul: 150_000_000, secondsUsed: 3600 },
      '2026-12-07': { bytesUsed: 620_000_000, dl: 520_000_000, ul: 100_000_000, secondsUsed: 2200 },
    }),
    makeUsage('u2', 'V200', {
      '2026-12-07': { bytesUsed: 700_000_000, dl: 600_000_000, ul: 100_000_000, secondsUsed: 2400 },
      '2026-12-08': { bytesUsed: 250_000_000, dl: 200_000_000, ul: 50_000_000, secondsUsed: 900 },
    }),
  ];

  const afterNewTraffic = computeWeeklyTopConsumers({
    window: week1,
    customers,
    customerVoucherUsages: usagesAfterNewTraffic,
    competitionReset: resetBaseline,
  });

  // u2 leads with 250 MB (full 2026-12-08), u1 has ONLY the 120 MB post-reset delta on 2026-12-07!
  assert.equal(afterNewTraffic.activeConsumersCount, 2);
  assert.equal(afterNewTraffic.winners[0].uid, 'u2');
  assert.equal(afterNewTraffic.winners[0].totalBytes, 250_000_000);
  assert.equal(afterNewTraffic.top10[1].uid, 'u1');
  assert.equal(afterNewTraffic.top10[1].totalBytes, 120_000_000);
  assert.equal(afterNewTraffic.top10[1].downloadBytes, 100_000_000);
  assert.equal(afterNewTraffic.top10[1].uploadBytes, 20_000_000);
  assert.equal(afterNewTraffic.totalWeeklyBytes, 370_000_000);

  // Next week automatic rollover: starts strictly from 0 MB with zero carry-over from week1
  const week2 = getAdenWeekWindowForYmd('2026-12-12'); // Sat 2026-12-12 .. Fri 2026-12-18
  const rolloverReset = buildRolloverWeeklyCompetitionReset({
    nextWeekWindow: week2,
    announcedWeekId: week1.weekId,
    previousResetRoundNumber: resetBaseline.resetRoundNumber,
    nowMillis: adenMillis('2026-12-12', 0, 5),
    actorUid: 'admin_mt',
  });
  const week2Fresh = computeWeeklyTopConsumers({
    window: week2,
    customers,
    customerVoucherUsages: usagesAfterNewTraffic,
    competitionReset: rolloverReset,
  });
  assert.equal(week2Fresh.activeConsumersCount, 0);
  assert.equal(week2Fresh.totalWeeklyBytes, 0);
  assert.equal(rolloverReset.resetRoundNumber, 2);
});
