import test from 'node:test';
import assert from 'node:assert/strict';
import type {
  AdminCustomerRecord,
  AdminSupportThread,
  CustomerVoucherUsageRecord,
  GameWinnerRecord,
  PrizeVoucherRecord,
  TombstoneEvent,
} from '../types/nitroFeatures.ts';
import {
  allocateWheelPrizeAtomically,
  buildBulkPrizeImportPreview,
  buildCustomerVouchersSummary,
  canTransitionPrizeStatus,
  computeAdminDashboardKpis,
  computeDeterministicCodeFingerprint,
  computeMultiUseVouchers,
  computeWheelWinnerStatusCounts,
  dedupeWinnersById,
  evaluateWinnerDualDeleteResult,
  filterAdminHubCustomers,
  filterAdminSupportThreads,
  CUSTOMER_ONLINE_WINDOW_MS,
  filterWheelOnlyWinners,
  isAdminAccountRecord,
  isCustomerConnected,
  maskPrizeCode,
  mergeCloudUserDocIntoAdminCustomer,
  mergeCustomersWithTombstones,
  mergeWinnerTombstones,
  parseLocalYmdEndMillis,
  parseLocalYmdStartMillis,
  reconcileVisibleWinnerSelection,
  resolveAdminInboxTargetThread,
  summarizePrizeDeletionTargets,
} from './adminHubLogic.ts';

test('buildBulkPrizeImportPreview validates with validateCardCode, detects batch & existing duplicates, and rejects invalid lines', () => {
  const existingHash = computeDeterministicCodeFingerprint('99887766');
  const preview = buildBulkPrizeImportPreview({
    rawText: [
      '',
      '  11223344  ',
      '99887766',
      '11223344',
      '12',
      'bad code!!',
      'WIN554433',
      '   ',
    ].join('\n'),
    existingCodeHashes: new Set([existingHash]),
    hashSyncFn: computeDeterministicCodeFingerprint,
  });

  assert.equal(preview.totalNonEmptyLines, 6);
  assert.deepEqual(preview.validCodes, ['11223344', 'WIN554433']);
  assert.equal(preview.duplicateInBatch.length, 1);
  assert.equal(preview.duplicateInBatch[0].normalizedCode, '11223344');
  assert.equal(preview.duplicateInInventory.length, 1);
  assert.equal(preview.duplicateInInventory[0].normalizedCode, '99887766');
  assert.equal(preview.invalidLines.length, 2);
});

test('allocateWheelPrizeAtomically allocates once, enforces monotonic states, and handles empty stock honestly', () => {
  const inventory: PrizeVoucherRecord[] = [
    {
      id: 'pv-1',
      encryptedCode: 'enc-1',
      codeHash: 'h-1',
      maskedCode: maskPrizeCode('77410011'),
      prizeProfile: '1GB 4M',
      status: 'AVAILABLE',
      createdAtMillis: 1000,
    },
  ];

  const first = allocateWheelPrizeAtomically({
    inventory,
    winnerUid: 'u1',
    winnerName: 'علي',
    winRecordId: 'win-1',
    nowMillis: 2000,
  });
  assert.ok(first.allocated);
  assert.equal(first.allocated?.status, 'ASSIGNED');
  assert.equal(first.allocated?.assignedToUid, 'u1');

  // Cannot revert ASSIGNED back to AVAILABLE
  assert.equal(canTransitionPrizeStatus('ASSIGNED', 'AVAILABLE'), false);
  assert.equal(canTransitionPrizeStatus('ASSIGNED', 'DELIVERED'), true);
  assert.equal(canTransitionPrizeStatus('DELIVERED', 'REDEEMED'), true);
  assert.equal(canTransitionPrizeStatus('REDEEMED', 'ASSIGNED'), false);

  // Second win with empty AVAILABLE stock does not fake an allocation
  const second = allocateWheelPrizeAtomically({
    inventory: first.inventory,
    winnerUid: 'u2',
    winnerName: 'سعيد',
    winRecordId: 'win-2',
    nowMillis: 3000,
  });
  assert.equal(second.allocated, null);
});

test('mergeCustomersWithTombstones prevents permanent-deleted customer resurrection on sync', () => {
  const existing: AdminCustomerRecord[] = [
    {
      uid: 'u-alive',
      fullName: 'صالح',
      email: 'saleh@example.com',
      phone: '771111111',
      role: 'user',
      isDeleted: false,
      remainingAttempts: 3,
      totalAttempts: 3,
      activeVoucher: '11112222',
      bytesUsedTotal: 100,
      remainBytesTotal: 900,
      sessionTimeLeft: '1d',
      dailyRecords: [],
      createdAtMillis: 1000,
      syncStatus: 'SYNCED',
    },
  ];
  const incoming: AdminCustomerRecord[] = [
    {
      ...existing[0],
      uid: 'u-dead',
      fullName: 'محذوف',
      email: 'dead@example.com',
      lastConnectedAtMillis: 9000,
    },
  ];
  const tombstones: TombstoneEvent[] = [
    {
      uid: 'u-dead',
      action: 'DELETE_PERMANENT',
      timestampMillis: 5000,
      actorUid: 'mt-admin',
    },
  ];

  const merged = mergeCustomersWithTombstones({ existing, incoming, tombstones });
  assert.equal(merged.length, 1);
  assert.equal(merged[0].uid, 'u-alive');
});

test('filterWheelOnlyWinners excludes ARROW wins and calculates priorWinsCount accurately', () => {
  const winners: GameWinnerRecord[] = [
    {
      id: 'w1',
      uid: 'u1',
      userName: 'أحمد',
      sourceVoucher: '1122',
      sourceProfile: '2M',
      freeVoucher: 'WIN1',
      prizeProfile: '1GB',
      gameType: 'WHEEL',
      wonAtMillis: 1000,
      deliveryStatus: 'DELIVERED',
    },
    {
      id: 'w2',
      uid: 'u1',
      userName: 'أحمد',
      sourceVoucher: '1122',
      sourceProfile: '2M',
      freeVoucher: 'WIN2',
      prizeProfile: '1GB',
      gameType: 'WHEEL',
      wonAtMillis: 3000,
      deliveryStatus: 'ASSIGNED',
    },
    {
      id: 'w3',
      uid: 'u2',
      userName: 'خالد',
      sourceVoucher: '3344',
      sourceProfile: '4M',
      freeVoucher: 'WIN3',
      prizeProfile: '1GB',
      gameType: 'ARROW',
      wonAtMillis: 4000,
    },
  ];

  const res = filterWheelOnlyWinners({ winners, searchQuery: '' });
  assert.equal(res.length, 2);
  assert.equal(res[0].winner.id, 'w2');
  assert.equal(res[0].priorWinsCount, 1);
});

test('filterAdminHubCustomers, filterAdminSupportThreads, and computeAdminDashboardKpis reflect real counts', () => {
  const now = 10_000_000_000;
  const customers: AdminCustomerRecord[] = [
    {
      uid: 'c1',
      fullName: 'مستخدم مزامن',
      email: 'c1@example.com',
      phone: '771111111',
      role: 'user',
      isDeleted: false,
      remainingAttempts: 2,
      totalAttempts: 3,
      activeVoucher: '774100',
      bytesUsedTotal: 1024,
      remainBytesTotal: 1024,
      sessionTimeLeft: '1d',
      dailyRecords: [],
      createdAtMillis: now - 1000,
      syncStatus: 'SYNCED',
      lastSyncedAtMillis: now,
    },
    {
      uid: 'c2',
      fullName: 'مستخدم معلق',
      email: 'c2@example.com',
      phone: '772222222',
      role: 'user',
      isDeleted: false,
      remainingAttempts: 3,
      totalAttempts: 3,
      activeVoucher: '—',
      bytesUsedTotal: 0,
      remainBytesTotal: 0,
      sessionTimeLeft: '',
      dailyRecords: [],
      createdAtMillis: now - 20 * 86_400_000,
      syncStatus: 'PENDING_SYNC',
    },
  ];
  const threads: AdminSupportThread[] = [
    {
      uid: 'c1',
      userName: 'مستخدم مزامن',
      userPhone: '771111111',
      lastMessage: 'مرحبا',
      updatedAtMillis: now,
      unreadByAdmin: 2,
      messages: [],
    },
  ];

  assert.equal(
    filterAdminHubCustomers({ customers, searchQuery: '', filter: 'UNSYNCED', nowMs: now }).length,
    1
  );
  assert.equal(
    filterAdminHubCustomers({ customers, searchQuery: 'c2', filter: 'ALL', nowMs: now }).length,
    1
  );
  assert.equal(
    filterAdminSupportThreads({ threads, searchQuery: '', statusFilter: 'UNREAD' }).length,
    1
  );

  const kpis = computeAdminDashboardKpis({
    customers,
    prizes: [
      {
        id: 'p1',
        encryptedCode: 'x',
        codeHash: 'y',
        maskedCode: '••••',
        prizeProfile: '1GB',
        status: 'AVAILABLE',
        createdAtMillis: 1,
      },
      {
        id: 'p2',
        encryptedCode: 'x2',
        codeHash: 'y2',
        maskedCode: '••••',
        prizeProfile: '1GB',
        status: 'DELIVERED',
        createdAtMillis: 2,
      },
    ],
    winners: [
      {
        id: 'w1',
        sourceVoucher: '1',
        sourceProfile: '2M',
        freeVoucher: '2',
        prizeProfile: '1GB',
        gameType: 'WHEEL',
        wonAtMillis: 3,
      },
    ],
    threads,
  });

  assert.equal(kpis.totalCustomers, 2);
  assert.equal(kpis.syncedCustomers, 1);
  assert.equal(kpis.pendingSyncCustomers, 1);
  assert.equal(kpis.availablePrizes, 1);
  assert.equal(kpis.distributedPrizes, 1);
  assert.equal(kpis.wheelWinnersCount, 1);
  assert.equal(kpis.unreadMessagesCount, 2);
});

test('computeMultiUseVouchers detects shared vouchers across >=2 customers with MB & time percentages', () => {
  const makeCust = (
    uid: string,
    fullName: string,
    phone: string,
    isDeleted = false,
    activeVoucher = '88776655'
  ): AdminCustomerRecord => ({
    uid,
    fullName,
    email: `${uid}@example.com`,
    phone,
    role: 'user',
    isDeleted,
    remainingAttempts: 2,
    totalAttempts: 3,
    activeVoucher,
    bytesUsedTotal: 0,
    remainBytesTotal: 0,
    sessionTimeLeft: '',
    dailyRecords: [],
    createdAtMillis: 1000,
  });

  const customers: AdminCustomerRecord[] = [
    makeCust('u1', 'سالم علي', '771000001'),
    makeCust('u2', 'خالد محمد', '772000002'),
    makeCust('u3', 'عمر محذوف', '773000003', true),
    makeCust('u4', 'منفرد', '774000004', false, '11223344'),
  ];

  const customerVouchers: CustomerVoucherUsageRecord[] = [
    {
      id: 'u1__88776655',
      uid: 'u1',
      customerName: 'سالم علي',
      voucherCode: '88776655',
      maskedCode: maskPrizeCode('88776655'),
      packageName: 'باقة 500 ريال',
      speedProfile: '4M',
      status: 'ACTIVE',
      bytesUsed: 750 * 1024 * 1024,
      downloadBytes: 700 * 1024 * 1024,
      uploadBytes: 50 * 1024 * 1024,
      secondsUsed: 3600,
      remainBytes: 250 * 1024 * 1024,
      sessionsCount: 2,
      firstLoginAtMillis: 1000,
      lastUsedAtMillis: 5000,
    },
    {
      id: 'u2__88776655',
      uid: 'u2',
      customerName: 'خالد محمد',
      voucherCode: '88776655',
      maskedCode: maskPrizeCode('88776655'),
      packageName: 'باقة 500 ريال',
      speedProfile: '4M',
      status: 'ENDED',
      bytesUsed: 250 * 1024 * 1024,
      downloadBytes: 230 * 1024 * 1024,
      uploadBytes: 20 * 1024 * 1024,
      secondsUsed: 1200,
      remainBytes: 250 * 1024 * 1024,
      sessionsCount: 1,
      firstLoginAtMillis: 2000,
      lastUsedAtMillis: 6000,
    },
    // Deleted customer should be excluded
    {
      id: 'u3__88776655',
      uid: 'u3',
      customerName: 'عمر محذوف',
      voucherCode: '88776655',
      maskedCode: maskPrizeCode('88776655'),
      packageName: 'باقة 500 ريال',
      speedProfile: '4M',
      status: 'ENDED',
      bytesUsed: 500 * 1024 * 1024,
      downloadBytes: 500 * 1024 * 1024,
      uploadBytes: 0,
      secondsUsed: 2000,
      remainBytes: 0,
      sessionsCount: 1,
      firstLoginAtMillis: 2500,
      lastUsedAtMillis: 7000,
    },
    // Zero-usage shared voucher edge case (division by zero safe)
    {
      id: 'u1__99001122',
      uid: 'u1',
      voucherCode: '99001122',
      maskedCode: maskPrizeCode('99001122'),
      packageName: 'باقة 200',
      speedProfile: '2M',
      status: 'ENDED',
      bytesUsed: 0,
      downloadBytes: 0,
      uploadBytes: 0,
      secondsUsed: 0,
      remainBytes: 0,
      sessionsCount: 1,
      firstLoginAtMillis: 1000,
      lastUsedAtMillis: 1000,
    },
    {
      id: 'u2__99001122',
      uid: 'u2',
      voucherCode: '99001122',
      maskedCode: maskPrizeCode('99001122'),
      packageName: 'باقة 200',
      speedProfile: '2M',
      status: 'ENDED',
      bytesUsed: 0,
      downloadBytes: 0,
      uploadBytes: 0,
      secondsUsed: 0,
      remainBytes: 0,
      sessionsCount: 1,
      firstLoginAtMillis: 1000,
      lastUsedAtMillis: 1000,
    },
    // Single-customer voucher should NOT appear
    {
      id: 'u4__11223344',
      uid: 'u4',
      voucherCode: '11223344',
      maskedCode: maskPrizeCode('11223344'),
      packageName: 'فردي',
      speedProfile: '2M',
      status: 'ACTIVE',
      bytesUsed: 100_000,
      downloadBytes: 100_000,
      uploadBytes: 0,
      secondsUsed: 600,
      remainBytes: 0,
      sessionsCount: 1,
      firstLoginAtMillis: 1000,
      lastUsedAtMillis: 1000,
    },
  ];

  const groups = computeMultiUseVouchers({ customers, customerVouchers });
  assert.equal(groups.length, 2);

  const sharedMain = groups.find((g) => g.voucherCode === '88776655');
  assert.ok(sharedMain);
  assert.equal(sharedMain.participantsCount, 2);
  assert.equal(sharedMain.participants[0].uid, 'u1');
  assert.equal(sharedMain.participants[0].bytesPercent, 75);
  assert.equal(sharedMain.participants[0].secondsPercent, 75);
  assert.equal(sharedMain.participants[1].uid, 'u2');
  assert.equal(sharedMain.participants[1].bytesPercent, 25);
  assert.equal(sharedMain.participants[1].secondsPercent, 25);

  const zeroShared = groups.find((g) => g.voucherCode === '99001122');
  assert.ok(zeroShared);
  assert.equal(zeroShared.participants[0].bytesPercent, 0);
  assert.equal(zeroShared.participants[0].secondsPercent, 0);

  // Search filter by participant phone or voucher code
  const filteredByPhone = computeMultiUseVouchers({
    customers,
    customerVouchers,
    searchQuery: '772000002',
  });
  assert.equal(filteredByPhone.length, 2);
  const filteredByCode = computeMultiUseVouchers({
    customers,
    customerVouchers,
    searchQuery: '88776655',
  });
  assert.equal(filteredByCode.length, 1);

  // Same customer duplicated locally (same email or phone) + placeholder UID must NOT trigger multi-use
  const sameAccountCustomers: AdminCustomerRecord[] = [
    {
      ...makeCust('real_uid_1', 'سامي أحمد', '775551122'),
      email: 'sami@example.com',
    },
    {
      ...makeCust('dup_uid_1', 'سامي أحمد', '775551122'),
      email: 'SAMI@example.com',
    },
    makeCust('local-device-subscriber', 'مشترك محلي', ''),
  ];
  const sameAccountVouchers: CustomerVoucherUsageRecord[] = [
    {
      id: 'real_uid_1__55443322',
      uid: 'real_uid_1',
      customerName: 'سامي أحمد',
      voucherCode: '55443322',
      maskedCode: maskPrizeCode('55443322'),
      packageName: 'باقة 300',
      speedProfile: '2M',
      status: 'ACTIVE',
      bytesUsed: 100_000,
      downloadBytes: 100_000,
      uploadBytes: 0,
      secondsUsed: 600,
      remainBytes: 0,
      sessionsCount: 1,
      firstLoginAtMillis: 1000,
      lastUsedAtMillis: 2000,
    },
    {
      id: 'dup_uid_1__55443322',
      uid: 'dup_uid_1',
      customerName: 'سامي أحمد',
      voucherCode: '55443322',
      maskedCode: maskPrizeCode('55443322'),
      packageName: 'باقة 300',
      speedProfile: '2M',
      status: 'ENDED',
      bytesUsed: 50_000,
      downloadBytes: 50_000,
      uploadBytes: 0,
      secondsUsed: 300,
      remainBytes: 0,
      sessionsCount: 1,
      firstLoginAtMillis: 1500,
      lastUsedAtMillis: 2500,
    },
    {
      id: 'local-device-subscriber__55443322',
      uid: 'local-device-subscriber',
      customerName: 'مشترك محلي',
      voucherCode: '55443322',
      maskedCode: maskPrizeCode('55443322'),
      packageName: 'باقة 300',
      speedProfile: '2M',
      status: 'ENDED',
      bytesUsed: 25_000,
      downloadBytes: 25_000,
      uploadBytes: 0,
      secondsUsed: 120,
      remainBytes: 0,
      sessionsCount: 1,
      firstLoginAtMillis: 1600,
      lastUsedAtMillis: 2600,
    },
  ];
  assert.equal(
    computeMultiUseVouchers({
      customers: sameAccountCustomers,
      customerVouchers: sameAccountVouchers,
    }).length,
    0
  );
});

test('buildCustomerVouchersSummary merges dailyRecords and summarizePrizeDeletionTargets counts distributed vs undistributed', () => {
  const customer: AdminCustomerRecord = {
    uid: 'u1',
    fullName: 'نواف',
    email: 'n@example.com',
    phone: '775555555',
    role: 'user',
    isDeleted: false,
    remainingAttempts: 1,
    totalAttempts: 1,
    activeVoucher: '55443322',
    bytesUsedTotal: 1000,
    remainBytesTotal: 500,
    sessionTimeLeft: '1h',
    dailyRecords: [
      {
        date: '2026-12-05',
        voucherCode: '55443322',
        bytesUsed: 400,
        secondsUsed: 120,
      },
      {
        date: '2026-12-06',
        voucherCode: '55443322',
        bytesUsed: 600,
        secondsUsed: 180,
      },
      {
        date: '2026-12-04',
        voucherCode: '11009988',
        bytesUsed: 200,
        secondsUsed: 60,
      },
    ],
    createdAtMillis: 1000,
    lastConnectedAtMillis: 2000,
  };

  const vouchers = buildCustomerVouchersSummary({
    customer,
    customerVouchers: [],
  });
  assert.equal(vouchers.length, 2);
  assert.equal(vouchers[0].voucherCode, '55443322');
  assert.equal(vouchers[0].bytesUsed, 1000);
  assert.equal(vouchers[0].secondsUsed, 300);

  const prizes: PrizeVoucherRecord[] = [
    {
      id: 'p1',
      encryptedCode: 'a',
      codeHash: 'ha',
      maskedCode: '11••22',
      prizeProfile: '1GB',
      status: 'AVAILABLE',
      createdAtMillis: 1,
    },
    {
      id: 'p2',
      encryptedCode: 'b',
      codeHash: 'hb',
      maskedCode: '33••44',
      prizeProfile: '1GB',
      status: 'ASSIGNED',
      createdAtMillis: 2,
    },
    {
      id: 'p3',
      encryptedCode: 'c',
      codeHash: 'hc',
      maskedCode: '55••66',
      prizeProfile: '1GB',
      status: 'DELIVERED',
      createdAtMillis: 3,
    },
  ];
  const delSummary = summarizePrizeDeletionTargets(prizes, ['p1', 'p2', 'p3']);
  assert.equal(delSummary.total, 3);
  assert.equal(delSummary.availableOrReserved, 1);
  assert.equal(delSummary.distributed, 2);

  const draft = resolveAdminInboxTargetThread([], {
    uid: 'u1',
    userName: 'نواف',
    userPhone: '775555555',
  });
  assert.equal(draft.uid, 'u1');
  assert.equal(draft.userName, 'نواف');
  assert.equal(draft.messages.length, 0);
});

test('filterWheelOnlyWinners & computeWheelWinnerStatusCounts filter by deliveryStatus, respect local TZ bounds, and dedupe duplicate IDs', () => {
  // Simulate GMT+3 timezone (+180 minutes)
  const tzPlus3 = 180;
  // 2026-12-04 00:05 GMT+3 == 2026-12-03 21:05 UTC
  const earlyLocalDec4 = Date.parse('2026-12-03T21:05:00Z');
  // 2026-12-05 23:55 GMT+3 == 2026-12-05 20:55 UTC
  const lateLocalDec5 = Date.parse('2026-12-05T20:55:00Z');
  // 2026-12-02 10:00 UTC == 13:00 GMT+3
  const dec2 = Date.parse('2026-12-02T10:00:00Z');

  assert.equal(parseLocalYmdStartMillis('2026-12-04', tzPlus3), Date.parse('2026-12-03T21:00:00Z'));
  assert.equal(parseLocalYmdEndMillis('2026-12-05', tzPlus3), Date.parse('2026-12-05T20:59:59.999Z'));

  const winners: GameWinnerRecord[] = [
    {
      id: 'w_deliv_1',
      uid: 'u1',
      userName: 'سالم',
      sourceVoucher: '1111',
      sourceProfile: '2M',
      freeVoucher: 'PRZ1',
      prizeProfile: '1GB',
      gameType: 'WHEEL',
      wonAtMillis: dec2,
      deliveryStatus: 'DELIVERED',
    },
    {
      id: 'w_assign_2',
      uid: 'u2',
      userName: 'عماد',
      sourceVoucher: '2222',
      sourceProfile: '2M',
      freeVoucher: 'PRZ2',
      prizeProfile: '1GB',
      gameType: 'WHEEL',
      wonAtMillis: earlyLocalDec4,
      deliveryStatus: 'ASSIGNED',
    },
    // Duplicate win ID from another sync source should be deduped once
    {
      id: 'w_assign_2',
      uid: 'u2',
      userName: 'عماد',
      sourceVoucher: '2222',
      sourceProfile: '2M',
      freeVoucher: 'PRZ2',
      prizeProfile: '1GB',
      gameType: 'WHEEL',
      wonAtMillis: earlyLocalDec4,
      deliveryStatus: 'ASSIGNED',
    },
    {
      id: 'w_oos_3',
      uid: 'u3',
      userName: 'طارق',
      sourceVoucher: '3333',
      sourceProfile: '2M',
      freeVoucher: '',
      prizeProfile: '1GB',
      gameType: 'WHEEL',
      wonAtMillis: lateLocalDec5,
    },
    {
      id: 'w_arrow_ignored',
      uid: 'u4',
      userName: 'سهم',
      sourceVoucher: '4444',
      sourceProfile: '2M',
      freeVoucher: 'PRZ4',
      prizeProfile: '1GB',
      gameType: 'ARROW',
      wonAtMillis: lateLocalDec5,
      deliveryStatus: 'DELIVERED',
    },
  ];

  const allCounts = computeWheelWinnerStatusCounts({
    winners,
    searchQuery: '',
    tzOffsetMinutes: tzPlus3,
  });
  assert.equal(allCounts.ALL, 3);
  assert.equal(allCounts.DELIVERED, 1);
  assert.equal(allCounts.ASSIGNED, 1);
  assert.equal(allCounts.OUT_OF_STOCK, 1);
  assert.equal(allCounts.REDEEMED, 0);

  const rangeCounts = computeWheelWinnerStatusCounts({
    winners,
    searchQuery: '',
    fromDateYmd: '2026-12-04',
    toDateYmd: '2026-12-05',
    tzOffsetMinutes: tzPlus3,
  });
  assert.equal(rangeCounts.ALL, 2);
  assert.equal(rangeCounts.DELIVERED, 0);
  assert.equal(rangeCounts.ASSIGNED, 1);
  assert.equal(rangeCounts.OUT_OF_STOCK, 1);

  const deliveredOnly = filterWheelOnlyWinners({
    winners,
    searchQuery: '',
    deliveryStatusFilter: 'DELIVERED',
    tzOffsetMinutes: tzPlus3,
  });
  assert.equal(deliveredOnly.length, 1);
  assert.equal(deliveredOnly[0].winner.id, 'w_deliv_1');
});

test('mergeWinnerTombstones, dedupeWinnersById, reconcileVisibleWinnerSelection, and evaluateWinnerDualDeleteResult prevent resurrection and enforce honest feedback', () => {
  // 1. Offline delete creates PENDING tombstone, cloud retry promotes monotonically to DONE and cannot regress to PENDING
  const offlinePending = [
    {
      winId: 'w_dead_1',
      deletedAtMillis: 1000,
      deletedByUid: 'mt-admin',
      cloudDeleteStatus: 'PENDING' as const,
      attempts: 0,
      lastAttemptMillis: null,
      lastError: 'غير متصل بالإنترنت',
    },
  ];
  const onlineConfirmed = [
    {
      winId: 'w_dead_1',
      deletedAtMillis: 1200,
      deletedByUid: 'mt-admin',
      cloudDeleteStatus: 'DONE' as const,
      attempts: 1,
      lastAttemptMillis: 1200,
      lastError: null,
    },
  ];
  const mergedMonotonic = mergeWinnerTombstones({
    existing: onlineConfirmed,
    incoming: offlinePending,
  });
  assert.equal(mergedMonotonic.length, 1);
  assert.equal(mergedMonotonic[0].cloudDeleteStatus, 'DONE');
  assert.equal(mergedMonotonic[0].lastError, null);

  // 2. Stale cloud/relay/backup records carrying deleted winId cannot resurrect once tombstoned
  const staleIncomingWinners: GameWinnerRecord[] = [
    {
      id: 'w_dead_1',
      uid: 'u1',
      userName: 'سجل قديم',
      sourceVoucher: '1111',
      sourceProfile: '2M',
      freeVoucher: 'PRZ1',
      prizeProfile: '1GB',
      gameType: 'WHEEL',
      wonAtMillis: 500,
      deliveryStatus: 'ASSIGNED',
    },
    {
      id: 'w_live_2',
      uid: 'u2',
      userName: 'سجل حي',
      sourceVoucher: '2222',
      sourceProfile: '2M',
      freeVoucher: 'PRZ2',
      prizeProfile: '1GB',
      gameType: 'WHEEL',
      wonAtMillis: 600,
      deliveryStatus: 'DELIVERED',
    },
  ];
  const filteredWinners = dedupeWinnersById(staleIncomingWinners, mergedMonotonic);
  assert.deepEqual(
    filteredWinners.map((w) => w.id),
    ['w_live_2']
  );

  // 3. Switching filters prunes out-of-scope selections cleanly
  const reconciled = reconcileVisibleWinnerSelection(
    ['w1', 'w2', 'w3'],
    ['w2', 'w4']
  );
  assert.deepEqual(reconciled, ['w2']);

  // 4. Dual delete outcome evaluation must NEVER claim BOTH_CONFIRMED unless both local and cloud are confirmed online
  const bothConfirmed = evaluateWinnerDualDeleteResult({
    requestedCount: 2,
    localDeletedOk: true,
    localDeletedCount: 2,
    isOnline: true,
    cloudConfirmedIdsCount: 2,
    cloudPendingIdsCount: 0,
    cloudFailedIdsCount: 0,
  });
  assert.equal(bothConfirmed.outcome, 'BOTH_CONFIRMED');
  assert.ok(bothConfirmed.messageAr.includes('القاعدة المحلية والسحابة معاً'));

  const offlineDeferred = evaluateWinnerDualDeleteResult({
    requestedCount: 2,
    localDeletedOk: true,
    localDeletedCount: 2,
    isOnline: false,
    cloudConfirmedIdsCount: 0,
    cloudPendingIdsCount: 2,
    cloudFailedIdsCount: 0,
  });
  assert.equal(offlineDeferred.outcome, 'LOCAL_DONE_CLOUD_PENDING');
  assert.ok(!offlineDeferred.messageAr.includes('القاعدة المحلية والسحابة معاً'));

  const cloudFailed = evaluateWinnerDualDeleteResult({
    requestedCount: 2,
    localDeletedOk: true,
    localDeletedCount: 2,
    isOnline: true,
    cloudConfirmedIdsCount: 1,
    cloudPendingIdsCount: 0,
    cloudFailedIdsCount: 1,
  });
  assert.equal(cloudFailed.outcome, 'LOCAL_DONE_CLOUD_PENDING');
  assert.ok(!cloudFailed.messageAr.includes('القاعدة المحلية والسحابة معاً'));

  const cloudOnlyLocalFail = evaluateWinnerDualDeleteResult({
    requestedCount: 1,
    localDeletedOk: false,
    localDeletedCount: 0,
    isOnline: true,
    cloudConfirmedIdsCount: 1,
    cloudPendingIdsCount: 0,
    cloudFailedIdsCount: 0,
  });
  assert.equal(cloudOnlyLocalFail.outcome, 'CLOUD_DONE_LOCAL_FAILED');
  assert.ok(!cloudOnlyLocalFail.messageAr.includes('القاعدة المحلية والسحابة معاً'));

  const totalFail = evaluateWinnerDualDeleteResult({
    requestedCount: 1,
    localDeletedOk: false,
    localDeletedCount: 0,
    isOnline: false,
    cloudConfirmedIdsCount: 0,
    cloudPendingIdsCount: 1,
    cloudFailedIdsCount: 0,
  });
  assert.equal(totalFail.outcome, 'FAILED');
});

test('isAdminAccountRecord excludes Super Admin strangerperson621@gmail.com and role=admin from customer lists and KPIs', () => {
  const adminByEmail: AdminCustomerRecord = {
    uid: 'uid-super-admin',
    fullName: 'MT',
    email: 'strangerperson621@gmail.com',
    phone: '770000000',
    role: 'user',
    isDeleted: false,
    remainingAttempts: 3,
    totalAttempts: 3,
    activeVoucher: '—',
    bytesUsedTotal: 0,
    remainBytesTotal: 0,
    sessionTimeLeft: '',
    dailyRecords: [],
    createdAtMillis: 1000,
    syncStatus: 'SYNCED',
  };
  const adminByRole: AdminCustomerRecord = {
    ...adminByEmail,
    uid: 'uid-role-admin',
    email: 'other-admin@example.com',
    role: 'admin',
  };
  const regularCustomer: AdminCustomerRecord = {
    ...adminByEmail,
    uid: 'uid-customer-1',
    fullName: 'عميل حقيقي',
    email: 'real.customer@example.com',
    role: 'user',
  };

  assert.equal(isAdminAccountRecord(adminByEmail), true);
  assert.equal(isAdminAccountRecord(adminByRole), true);
  assert.equal(isAdminAccountRecord(regularCustomer), false);

  const merged = mergeCustomersWithTombstones({
    existing: [adminByEmail],
    incoming: [adminByRole, regularCustomer],
    tombstones: [],
  });
  assert.deepEqual(
    merged.map((c) => c.uid),
    ['uid-customer-1']
  );

  const filtered = filterAdminHubCustomers({
    customers: [adminByEmail, adminByRole, regularCustomer],
    searchQuery: '',
    filter: 'ALL',
    nowMs: 5000,
  });
  assert.deepEqual(
    filtered.map((c) => c.uid),
    ['uid-customer-1']
  );

  const kpis = computeAdminDashboardKpis({
    customers: [adminByEmail, adminByRole, regularCustomer],
    prizes: [],
    winners: [],
    threads: [],
  });
  assert.equal(kpis.totalCustomers, 1);
});

test('mergeCloudUserDocIntoAdminCustomer hydrates fresh cloud /users records, preserves local telemetry, and excludes admin accounts', () => {
  const now = 1_797_700_000_000;

  // 1. Fresh registered customer from Firestore /users with no prior local record
  const fresh = mergeCloudUserDocIntoAdminCustomer({
    cloudDoc: {
      docId: 'uid_cust_1',
      uid: 'uid_cust_1',
      full_name: 'أحمد العولقي',
      email: 'ahmed@example.com',
      phone: '771234567',
      role: 'user',
      is_deleted: false,
      remaining_game_attempts: 4,
      createdAtMillis: now - 60_000,
    },
    existingLocal: null,
    nowMillis: now,
  });
  assert.ok(fresh);
  assert.equal(fresh.uid, 'uid_cust_1');
  assert.equal(fresh.fullName, 'أحمد العولقي');
  assert.equal(fresh.email, 'ahmed@example.com');
  assert.equal(fresh.phone, '771234567');
  assert.equal(fresh.role, 'user');
  assert.equal(fresh.isDeleted, false);
  assert.equal(fresh.remainingAttempts, 4);
  assert.equal(fresh.totalAttempts, 4);
  assert.equal(fresh.syncStatus, 'SYNCED');
  assert.equal(fresh.activeVoucher, '—');

  // 2. Refreshing from Firestore /users preserves richer local hotspot telemetry
  const localWithTelemetry: AdminCustomerRecord = {
    ...fresh,
    activeVoucher: '77410022',
    bytesUsedTotal: 450_000_000,
    remainBytesTotal: 550_000_000,
    sessionTimeLeft: '3h 20m',
    usedVouchersCount: 3,
    lastConnectedAtMillis: now - 5_000,
    dailyRecords: [
      {
        date: '2026-12-19',
        voucherCode: '77410022',
        bytesUsed: 450_000_000,
        secondsUsed: 1800,
      },
    ],
  };
  const refreshed = mergeCloudUserDocIntoAdminCustomer({
    cloudDoc: {
      docId: 'uid_cust_1',
      uid: 'uid_cust_1',
      full_name: 'أحمد العولقي المحدث',
      email: 'ahmed@example.com',
      phone: '779999999',
      role: 'user',
      is_deleted: false,
      remaining_game_attempts: 2,
      createdAtMillis: now - 60_000,
    },
    existingLocal: localWithTelemetry,
    nowMillis: now + 10_000,
  });
  assert.ok(refreshed);
  assert.equal(refreshed.fullName, 'أحمد العولقي المحدث');
  assert.equal(refreshed.phone, '779999999');
  assert.equal(refreshed.remainingAttempts, 2);
  assert.equal(refreshed.totalAttempts, 4);
  assert.equal(refreshed.activeVoucher, '77410022');
  assert.equal(refreshed.bytesUsedTotal, 450_000_000);
  assert.equal(refreshed.remainBytesTotal, 550_000_000);
  assert.equal(refreshed.sessionTimeLeft, '3h 20m');
  assert.equal(refreshed.usedVouchersCount, 3);
  assert.equal(refreshed.dailyRecords.length, 1);

  // 3. Super Admin email and role=admin are always excluded
  const skippedSuperAdmin = mergeCloudUserDocIntoAdminCustomer({
    cloudDoc: {
      docId: 'uid_admin_1',
      uid: 'uid_admin_1',
      full_name: 'MT',
      email: 'strangerperson621@gmail.com',
      phone: '770000000',
      role: 'user',
      is_deleted: false,
    },
    existingLocal: null,
    nowMillis: now,
  });
  assert.equal(skippedSuperAdmin, null);

  const skippedRoleAdmin = mergeCloudUserDocIntoAdminCustomer({
    cloudDoc: {
      docId: 'uid_admin_2',
      uid: 'uid_admin_2',
      full_name: 'Admin 2',
      email: 'op@example.com',
      phone: '770000001',
      role: 'admin',
      is_deleted: false,
    },
    existingLocal: null,
    nowMillis: now,
  });
  assert.equal(skippedRoleAdmin, null);
});

test('isCustomerConnected and ONLINE/OFFLINE customer filters classify connection state accurately', () => {
  const now = 1_797_700_000_000;
  const makeCust = (
    uid: string,
    overrides: Partial<AdminCustomerRecord> = {}
  ): AdminCustomerRecord => ({
    uid,
    fullName: `عميل ${uid}`,
    email: `${uid}@example.com`,
    phone: '771000000',
    role: 'user',
    isDeleted: false,
    isDisabled: false,
    remainingAttempts: 3,
    totalAttempts: 3,
    activeVoucher: '—',
    bytesUsedTotal: 0,
    remainBytesTotal: 0,
    sessionTimeLeft: '',
    dailyRecords: [],
    createdAtMillis: now - 60_000,
    ...overrides,
  });

  const recentHeartbeat = makeCust('online-heartbeat', {
    lastConnectedAtMillis: now - CUSTOMER_ONLINE_WINDOW_MS + 10_000,
  });
  const activeSession = makeCust('online-session', {
    activeVoucher: '77410099',
    sessionTimeLeft: '2h 15m',
    lastConnectedAtMillis: now - 2 * 60 * 60 * 1000,
  });
  const offlineDisconnectedLabel = makeCust('offline-label', {
    activeVoucher: '77410099',
    sessionTimeLeft: 'غير متصل',
    lastConnectedAtMillis: now - 2 * 60 * 60 * 1000,
  });
  const offlineRelayed = makeCust('offline-relayed', {
    activeVoucher: '77410099',
    sessionTimeLeft: 'مرحّل للمركز المحلي',
  });
  const offlineStale = makeCust('offline-stale', {
    activeVoucher: '77410099',
    sessionTimeLeft: '2h 15m',
    lastConnectedAtMillis: now - 25 * 60 * 60 * 1000,
  });
  const disabledRecent = makeCust('disabled-recent', {
    isDisabled: true,
    lastConnectedAtMillis: now - 5_000,
  });
  const deletedRecent = makeCust('deleted-recent', {
    isDeleted: true,
    lastConnectedAtMillis: now - 5_000,
  });

  assert.equal(isCustomerConnected(recentHeartbeat, now), true);
  assert.equal(isCustomerConnected(activeSession, now), true);
  assert.equal(isCustomerConnected(offlineDisconnectedLabel, now), false);
  assert.equal(isCustomerConnected(offlineRelayed, now), false);
  assert.equal(isCustomerConnected(offlineStale, now), false);
  assert.equal(isCustomerConnected(disabledRecent, now), false);
  assert.equal(isCustomerConnected(deletedRecent, now), false);

  const all = [
    recentHeartbeat,
    activeSession,
    offlineDisconnectedLabel,
    offlineRelayed,
    offlineStale,
    disabledRecent,
    deletedRecent,
  ];

  const onlineList = filterAdminHubCustomers({
    customers: all,
    searchQuery: '',
    filter: 'ONLINE',
    nowMs: now,
  });
  assert.deepEqual(
    onlineList.map((c) => c.uid).sort(),
    ['online-heartbeat', 'online-session']
  );

  const offlineList = filterAdminHubCustomers({
    customers: all,
    searchQuery: '',
    filter: 'OFFLINE',
    nowMs: now,
  });
  assert.deepEqual(
    offlineList.map((c) => c.uid).sort(),
    ['offline-label', 'offline-relayed', 'offline-stale']
  );
});

