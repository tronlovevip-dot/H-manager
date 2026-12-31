import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyCanonicalCustomerNamesToDeviceLocations,
  applyCanonicalCustomerNamesToPrizes,
  applyCanonicalCustomerNamesToPublicWinners,
  applyCanonicalCustomerNamesToThreads,
  applyCanonicalCustomerNamesToVoucherUsages,
  applyCanonicalCustomerNamesToWeeklyArchives,
  applyCanonicalCustomerNamesToWeeklyDeliveries,
  applyCanonicalCustomerNamesToWeeklyPrizeCodes,
  applyCanonicalCustomerNamesToWinners,
  buildCustomerNameMap,
  renameCustomerInLeaderboardEntries,
  replaceWinnerNameInShowcase,
  resolveCanonicalCustomerName,
  applyAuditedCustomerRenameToWeeklyArchive,
  doesWeeklyShowcaseNeedNameSync,
  resolveCanonicalWeeklyShowcase,
} from './customerNameSyncLogic';
import type {
  AdminSupportThread,
  CustomerVoucherUsageRecord,
  GameWinnerRecord,
  PrizeVoucherRecord,
  PublicWinnerEntry,
  WeeklyPrizeCodeRecord,
  WeeklyTopConsumerArchiveRecord,
  WeeklyWinnerDeliveryRecord,
  WeeklyWinnerShowcaseConfig,
} from '../types/nitroFeatures';
import type { DeviceLocationsAggregationResult } from '../services/deviceLocationsService';

test('buildCustomerNameMap normalizes whitespace and prioritizes explicit overrides', () => {
  const map = buildCustomerNameMap(
    [
      { uid: 'u1', fullName: '  أحمد   سالم ' },
      { uid: 'u2', fullName: 'خالد القديم' },
    ],
    [{ uid: 'u2', fullName: 'خالد الجديد' }]
  );

  assert.equal(map.get('u1'), 'أحمد سالم');
  assert.equal(map.get('u2'), 'خالد الجديد');
  assert.equal(
    resolveCanonicalCustomerName('u2', 'الاسم القديم', map),
    'خالد الجديد'
  );
  assert.equal(
    resolveCanonicalCustomerName('u_unknown', 'اسم محفوظ', map),
    'اسم محفوظ'
  );
  assert.equal(resolveCanonicalCustomerName('u_unknown', '', map), 'مشترك نيترو');
});

test('applyCanonicalCustomerNames propagates renamed customer across threads, winners, public winners, prizes, and usages', () => {
  const nameMap = buildCustomerNameMap([{ uid: 'u1', fullName: 'طارق نيترو' }]);

  const threads: AdminSupportThread[] = [
    {
      uid: 'u1',
      userName: 'طارق القديم',
      userPhone: '771234567',
      lastMessage: 'مرحباً',
      updatedAtMillis: 1000,
      unreadByAdmin: 1,
      status: 'OPEN',
      messages: [],
    },
  ];
  const updatedThreads = applyCanonicalCustomerNamesToThreads(threads, nameMap);
  assert.equal(updatedThreads[0].userName, 'طارق نيترو');

  const winners: GameWinnerRecord[] = [
    {
      id: 'w1',
      uid: 'u1',
      userName: 'طارق القديم',
      userPhone: '771234567',
      sourceVoucher: '1111',
      sourceProfile: '2G',
      freeVoucher: '2222',
      prizeProfile: '1G',
      gameType: 'NITRO_CARDS',
      wonAtMillis: 1000,
    },
  ];
  const updatedWinners = applyCanonicalCustomerNamesToWinners(winners, nameMap);
  assert.equal(updatedWinners[0].userName, 'طارق نيترو');

  const publicWinners: PublicWinnerEntry[] = [
    {
      id: 'pw1',
      uid: 'u1',
      accountName: 'طارق القديم',
      gameType: 'NITRO_CARDS',
      prizeProfile: '1G',
      wonAtMillis: 1000,
    },
  ];
  const updatedPublic = applyCanonicalCustomerNamesToPublicWinners(publicWinners, nameMap);
  assert.equal(updatedPublic[0].accountName, 'طارق نيترو');

  const prizes: PrizeVoucherRecord[] = [
    {
      id: 'p1',
      encryptedCode: 'enc',
      codeHash: 'hash',
      maskedCode: '****1234',
      prizeProfile: '1G',
      status: 'ASSIGNED',
      createdAtMillis: 1000,
      assignedAtMillis: 1100,
      assignedToUid: 'u1',
      assignedToName: 'طارق القديم',
    },
  ];
  const updatedPrizes = applyCanonicalCustomerNamesToPrizes(prizes, nameMap);
  assert.equal(updatedPrizes[0].assignedToName, 'طارق نيترو');

  const usages: CustomerVoucherUsageRecord[] = [
    {
      id: 'u1__CODE1',
      uid: 'u1',
      customerName: 'طارق القديم',
      voucherCode: 'CODE1',
      maskedCode: '****ODE1',
      packageName: '1G',
      speedProfile: '4M',
      status: 'ACTIVE',
      bytesUsed: 500,
      downloadBytes: 400,
      uploadBytes: 100,
      secondsUsed: 60,
      remainBytes: 500,
      sessionsCount: 1,
      firstLoginAtMillis: 1000,
      lastUsedAtMillis: 2000,
    },
  ];
  const updatedUsages = applyCanonicalCustomerNamesToVoucherUsages(usages, nameMap);
  assert.equal(updatedUsages[0].customerName, 'طارق نيترو');
});

test('applyCanonicalCustomerNames updates weekly archives, deliveries, prize codes, showcase, and device locations', () => {
  const nameMap = buildCustomerNameMap([{ uid: 'u9', fullName: 'سالم المحدث' }]);

  const archives: WeeklyTopConsumerArchiveRecord[] = [
    {
      weekId: '2026-W20',
      startYmd: '2026-05-16',
      endYmd: '2026-05-22',
      startAtMillis: 1000,
      endAtMillis: 2000,
      status: 'FINALIZED',
      finalizedAtMillis: 2100,
      totalWeeklyBytes: 5000,
      totalWeeklyDownloadBytes: 4000,
      totalWeeklyUploadBytes: 1000,
      hasSeparateDlUl: true,
      activeConsumersCount: 1,
      isJointTie: false,
      winners: [
        {
          uid: 'u9',
          customerName: 'سالم القديم',
          primaryVoucherCode: 'CODE9',
          primaryMaskedVoucher: '****DE9',
          totalBytes: 5000,
          downloadBytes: 4000,
          uploadBytes: 1000,
          hasSeparateDlUl: true,
          percentOfTotal: 100,
          lastActivityAtMillis: 1900,
        },
      ],
      top10: [
        {
          rank: 1,
          uid: 'u9',
          customerName: 'سالم القديم',
          primaryVoucherCode: 'CODE9',
          primaryMaskedVoucher: '****DE9',
          linkedVouchersCount: 1,
          vouchers: [],
          dailyPoints: [],
          totalBytes: 5000,
          downloadBytes: 4000,
          uploadBytes: 1000,
          hasSeparateDlUl: true,
          percentOfTotal: 100,
          lastActivityAtMillis: 1900,
          dataProvenance: 'DAILY_BREAKDOWN',
        },
      ],
      correctionLogs: [],
    },
  ];

  const resolvedArchives = applyCanonicalCustomerNamesToWeeklyArchives(archives, nameMap);
  assert.equal(resolvedArchives[0].winners[0].customerName, 'سالم المحدث');
  assert.equal(resolvedArchives[0].top10[0].customerName, 'سالم المحدث');

  const deliveries: WeeklyWinnerDeliveryRecord[] = [
    {
      deliveryId: '2026-W20__u9',
      weekId: '2026-W20',
      startYmd: '2026-05-16',
      endYmd: '2026-05-22',
      winnerUid: 'u9',
      winnerName: 'سالم القديم',
      prizeCode: 'GIFT9999',
      maskedCode: '****9999',
      giftLabel: 'جائزة',
      sentAtMillis: 3000,
      sentByUid: 'mt',
      acknowledgedAtMillis: null,
    },
  ];
  assert.equal(
    applyCanonicalCustomerNamesToWeeklyDeliveries(deliveries, nameMap)[0].winnerName,
    'سالم المحدث'
  );

  const codes: WeeklyPrizeCodeRecord[] = [
    {
      id: 'pc1',
      code: 'GIFT9999',
      codeHash: 'hash9999',
      maskedCode: '****9999',
      label: 'جائزة',
      status: 'SENT',
      createdAtMillis: 1000,
      assignedWeekId: '2026-W20',
      assignedWinnerUid: 'u9',
      assignedWinnerName: 'سالم القديم',
      sentAtMillis: 3000,
    },
  ];
  assert.equal(
    applyCanonicalCustomerNamesToWeeklyPrizeCodes(codes, nameMap)[0].assignedWinnerName,
    'سالم المحدث'
  );

  const showcase: WeeklyWinnerShowcaseConfig = {
    isVisible: true,
    weekId: '2026-W20',
    startYmd: '2026-05-16',
    endYmd: '2026-05-22',
    isJointTie: false,
    winners: [{ customerName: 'سالم القديم', totalBytes: 5000 }],
    updatedAtMillis: 3000,
  };
  const resolvedShowcase = resolveCanonicalWeeklyShowcase(showcase, resolvedArchives);
  assert.equal(resolvedShowcase.winners[0].customerName, 'سالم المحدث');

  // Verify audited rename increments correctionLogs strictly for Firestore rule compliance
  assert.equal(doesWeeklyShowcaseNeedNameSync(showcase, resolvedArchives[0]), true);
  assert.equal(doesWeeklyShowcaseNeedNameSync(resolvedShowcase, resolvedArchives[0]), false);
  const audited = applyAuditedCustomerRenameToWeeklyArchive(
    archives[0],
    nameMap,
    'admin-1',
    9999
  );
  assert.notEqual(audited, archives[0]);
  assert.equal(audited.winners[0].customerName, 'سالم المحدث');
  assert.equal(audited.top10[0].customerName, 'سالم المحدث');
  assert.equal(audited.correctionLogs.length, (archives[0].correctionLogs?.length ?? 0) + 1);
  assert.deepEqual(audited.correctionLogs[audited.correctionLogs.length - 1].previousWinnerNames, ['سالم القديم']);
  assert.deepEqual(audited.correctionLogs[audited.correctionLogs.length - 1].newWinnerNames, ['سالم المحدث']);
  // Re-running with identical names is an idempotent no-op
  assert.equal(applyAuditedCustomerRenameToWeeklyArchive(audited, nameMap, 'admin-1', 10000), audited);

  const deviceIndex: DeviceLocationsAggregationResult = {
    schemaVersion: 1,
    generatedAt: '2026-05-22T00:00:00.000Z',
    devices: [
      {
        deviceId: 'aa:bb:cc:dd:ee:ff',
        docId: 'wifi_1',
        ssid: 'NITRO-AP1',
        bssid: 'aa:bb:cc:dd:ee:ff',
        lat: 12.8,
        lng: 45.0,
        accuracy: 15,
        isMapped: true,
        coordinateSource: 'median_accurate',
        accurateReadingCount: 3,
        totalReadingCount: 3,
        clientCount: 1,
        lastSeenAt: '2026-05-22T00:00:00.000Z',
        connectedClients: [
          {
            customerId: 'u9',
            displayName: 'سالم القديم',
            usernameOrAccountRef: '771111111',
            lastSeenAt: '2026-05-22T00:00:00.000Z',
            lat: 12.8,
            lng: 45.0,
            accuracy: 15,
          },
        ],
      },
    ],
    summary: {
      totalDevices: 1,
      mappedDevices: 1,
      unmappedDevicesCount: 0,
      topDevice: {
        deviceId: 'aa:bb:cc:dd:ee:ff',
        ssid: 'NITRO-AP1',
        bssid: 'aa:bb:cc:dd:ee:ff',
        clientCount: 1,
      },
    },
  };
  const resolvedDevices = applyCanonicalCustomerNamesToDeviceLocations(deviceIndex, nameMap);
  assert.equal(
    resolvedDevices?.devices[0].connectedClients[0].displayName,
    'سالم المحدث'
  );
});

test('renameCustomerInLeaderboardEntries updates matching userId entry cleanly without mutating others', () => {
  const original = [
    { userId: 'u1', displayName: 'أحمد القديم', totalPoints: 20, rank: 1 },
    { userId: 'u2', displayName: 'علي', totalPoints: 15, rank: 2 },
  ];
  const res = renameCustomerInLeaderboardEntries(original, 'u1', 'أحمد الجديد');
  assert.equal(res.changed, true);
  assert.equal(res.entries[0].displayName, 'أحمد الجديد');
  assert.equal(res.entries[1].displayName, 'علي');

  const noChange = renameCustomerInLeaderboardEntries(res.entries, 'u1', 'أحمد الجديد');
  assert.equal(noChange.changed, false);
});

test('replaceWinnerNameInShowcase updates matching winner case-insensitively while preserving metadata', () => {
  const showcase: WeeklyWinnerShowcaseConfig = {
    isVisible: true,
    weekId: '2026-12-19',
    startYmd: '2026-12-19',
    endYmd: '2026-12-25',
    isJointTie: false,
    winners: [{ customerName: 'Motalk', totalBytes: 9154146545 }],
    updatedAtMillis: 1000,
    updatedByUid: 'admin-1',
  };

  const updated = replaceWinnerNameInShowcase(showcase, '  motalk  ', 'أحمد محمد');
  assert.ok(updated && updated !== showcase);
  assert.equal(updated.weekId, '2026-12-19');
  assert.equal(updated.isVisible, true);
  assert.equal(updated.winners[0].customerName, 'أحمد محمد');
  assert.equal(updated.winners[0].totalBytes, 9154146545);

  const unchanged = replaceWinnerNameInShowcase(updated, 'شخص آخر', 'اسم جديد');
  assert.equal(unchanged, updated);
});

test('rename sync pipeline prefers auth.currentUser.uid, tracks remote showcase, and propagates prevName', async () => {
  const fs = await import('node:fs');
  const rewardsSvc = fs.readFileSync('src/services/weeklyWinnerRewardsService.ts', 'utf8');
  const routeHandlers = fs.readFileSync('src/hooks/usePortalAdminRouteHandlers.ts', 'utf8');
  const domainHook = fs.readFileSync('src/state/useWeeklyRewardsDomain.ts', 'utf8');
  const firebaseSvc = fs.readFileSync('src/services/nitroFirebaseService.ts', 'utf8');

  assert.ok(rewardsSvc.includes('auth.currentUser?.uid || params.adminUid'));
  assert.ok(rewardsSvc.includes('saveWeeklyWinnerShowcaseDirect'));
  assert.ok(rewardsSvc.includes('fetchRemoteWeeklyWinnerShowcaseStatus'));
  assert.ok(routeHandlers.includes('applyAuditedCustomerRenameToWeeklyArchive'));
  assert.ok(domainHook.includes('remoteWeeklyShowcase'));
  assert.ok(firebaseSvc.includes('prevName: prevName || updates.prevName'));
  assert.ok(firebaseSvc.includes('await propagateCustomerNameToCloud('));
  assert.ok(firebaseSvc.includes('outcome.conflictError ='));

  const syncSvc = fs.readFileSync('src/services/customerNameSyncService.ts', 'utf8');
  assert.ok(syncSvc.includes('skipLocalShowcaseUpdate'));
  assert.ok(syncSvc.includes('if (!remoteShowcaseRes.ok)'));
  assert.ok(syncSvc.includes('result.archiveSyncError = true'));

  const mutationHook = fs.readFileSync('src/hooks/usePortalAdminMutationHandlers.ts', 'utf8');
  assert.ok(mutationHook.includes('if (cloudRes.conflictError)'));
  assert.ok(mutationHook.includes("syncStatus: cloudRes.userUpdated ? 'SYNCED' : 'PENDING_SYNC'"));

  const portalSrc = fs.readFileSync('src/components/PortalPreview.tsx', 'utf8');
  assert.ok(portalSrc.includes('skipLocalShowcaseUpdate: !isCloudAdmin'));
});

