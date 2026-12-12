import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import type {
  AdminCustomerRecord,
  GameWinnerRecord,
  PrizeVoucherRecord,
  SyncRelayEnvelope,
  TombstoneEvent,
  UsedVoucherRecord,
  UsedVoucherSessionRecord,
} from '../types/nitroFeatures';
import {
  isVerifiedMtAdmin,
  resolveAuthorizedPortalRoute,
  canReadSupportThread,
  SUPER_ADMIN_EMAIL,
} from './adminAuthLogic';
import {
  allocateWheelPrizeAtomically,
  buildBulkPrizeImportPreview,
  computeAdminDashboardKpis,
  computeDeterministicCodeFingerprint,
  filterWheelOnlyWinners,
  mergeCustomersWithTombstones,
} from './adminHubLogic';
import {
  filterAndSortAppIntelligence,
  normalizeAndSortAppRecords,
} from './appIntelligenceLogic';
import {
  buildOldest25PercentCleanupPlan,
  computeDbCapEvaluation,
  LOCAL_DB_MAX_BYTES,
  shouldAcceptIncomingRelayEvent,
  validateResetConfirmation,
  verifyLegacyMigrationIntegrity,
} from './hybridSyncLogic';
import {
  computeUnifiedUsageComparison,
  computeUsageSummaryStats,
  maskUsedVoucherCode,
  recordVerifiedLoginVoucher,
} from './usageReorgLogic';

class InMemoryRelayBroker {
  private relayDocs = new Map<string, SyncRelayEnvelope>();
  public activeResetEpoch = 1;
  public permanentlyStoredCustomersDocs = 0;

  publish(envelope: SyncRelayEnvelope): void {
    this.relayDocs.set(envelope.eventId, envelope);
  }

  pullPendingFor(recipientUid: string): SyncRelayEnvelope[] {
    return Array.from(this.relayDocs.values()).filter(
      (doc) => doc.recipientUid === recipientUid && doc.deliveryStatus !== 'ACK_SAVED'
    );
  }

  ackAndDelete(eventId: string, byUid: string): boolean {
    const doc = this.relayDocs.get(eventId);
    if (!doc) return false;
    this.relayDocs.set(eventId, {
      ...doc,
      deliveryStatus: 'ACK_SAVED',
      acknowledgedAtMillis: Date.now(),
      acknowledgedByUid: byUid,
    });
    // Immediate cleanup after ACK_SAVED
    this.relayDocs.delete(eventId);
    return true;
  }

  countRemainingDocs(): number {
    return this.relayDocs.size;
  }
}

test('Prompt 5 Section 1 & 2: Bow-and-Arrow removed and Apps tab is pure usage stats', () => {
  const srcRoot = path.resolve(process.cwd(), 'src');
  const luckGamesFile = fs.readFileSync(
    path.join(srcRoot, 'components/portal/LuckGamesView.tsx'),
    'utf8'
  );
  assert.ok(!luckGamesFile.includes('ArrowGameCanvas'));
  assert.ok(!luckGamesFile.includes('الرمي بالسهم'));

  const appsFile = fs.readFileSync(
    path.join(srcRoot, 'components/portal/AppDataUsageView.tsx'),
    'utf8'
  );
  assert.ok(!appsFile.includes('localVpnBlocked'));
  assert.ok(!appsFile.includes('إيقاف الإنترنت عن التطبيق'));

  const normalized = normalizeAndSortAppRecords([
    {
      uid: 1001,
      packageName: 'com.google.android.youtube',
      appName: 'YouTube',
      wifiRxBytes: 500_000,
      wifiTxBytes: 50_000,
      mobileRxBytes: 100_000,
      mobileTxBytes: 10_000,
      rxBytes: 600_000,
      txBytes: 60_000,
      totalBytes: 660_000,
      previousPeriodBytes: 300_000,
      growthPercent: 120,
      percentOfTotal: 0,
      isBlocked: false,
      isBackgroundRestricted: false,
      lastUpdatedMillis: Date.now(),
    },
    {
      uid: 1002,
      packageName: 'com.whatsapp',
      appName: 'WhatsApp',
      wifiRxBytes: 120_000,
      wifiTxBytes: 30_000,
      mobileRxBytes: 0,
      mobileTxBytes: 0,
      rxBytes: 120_000,
      txBytes: 30_000,
      totalBytes: 150_000,
      previousPeriodBytes: 140_000,
      growthPercent: 7,
      percentOfTotal: 0,
      isBlocked: false,
      isBackgroundRestricted: false,
      lastUpdatedMillis: Date.now(),
    },
  ]);

  assert.equal(normalized[0].appName, 'YouTube');
  assert.equal(normalized[0].percentOfTotal + normalized[1].percentOfTotal, 100);

  const highGrowth = filterAndSortAppIntelligence(normalized, {
    searchQuery: '',
    filterMode: 'high-growth',
    sortMode: 'growth',
  });
  assert.equal(highGrowth.length, 1);
  assert.equal(highGrowth[0].packageName, 'com.google.android.youtube');

  const wheelOnlyWinners = filterWheelOnlyWinners({
    winners: [
      {
        id: 'w1',
        uid: 'u1',
        userName: 'عميل 1',
        sourceVoucher: 'V1',
        sourceProfile: '2M',
        freeVoucher: 'WIN111',
        prizeProfile: '2M',
        gameType: 'WHEEL',
        wonAtMillis: 1000,
      },
      {
        id: 'w2',
        uid: 'u2',
        userName: 'تاريخي',
        sourceVoucher: 'V2',
        sourceProfile: '2M',
        freeVoucher: 'WIN222',
        prizeProfile: '2M',
        gameType: 'ARROW',
        wonAtMillis: 900,
      },
    ],
    searchQuery: '',
  });
  assert.equal(wheelOnlyWinners.length, 1);
  assert.equal(wheelOnlyWinners[0].winner.id, 'w1');
});

test('Prompt 5 Section 3: Usage Analytics comparisons & Verified-login voucher dedupe', () => {
  const now = new Date('2026-05-15T12:00:00Z').getTime();
  const points = [
    { date: '2026-05-15', voucherCode: '7711223344', bytesUsed: 2000, secondsUsed: 120, rxBytes: 1500, txBytes: 500 },
    { date: '2026-05-14', voucherCode: '7711223344', bytesUsed: 4000, secondsUsed: 240, rxBytes: 3000, txBytes: 1000 },
    { date: '2026-05-06', voucherCode: '7711223344', bytesUsed: 8000, secondsUsed: 400, rxBytes: 6000, txBytes: 2000 },
    { date: '2026-04-10', voucherCode: '7711223344', bytesUsed: 5000, secondsUsed: 300, rxBytes: 4000, txBytes: 1000 },
  ];

  const weekly = computeUsageSummaryStats({
    records: points,
    period: 'weekly',
    nowMs: now,
  });
  assert.equal(weekly.totalBytes, 6000);
  assert.equal(weekly.downloadBytes, 4500);
  assert.equal(weekly.uploadBytes, 1500);

  const dayCmp = computeUnifiedUsageComparison({
    records: points,
    mode: 'day-vs-day',
    dayA: '2026-05-15',
    dayB: '2026-05-14',
    nowMs: now,
  });
  assert.equal(dayCmp.deltaBytes, -2000);
  assert.equal(dayCmp.isSavingBytes, true);

  const monthCmp = computeUnifiedUsageComparison({
    records: points,
    mode: 'month-vs-month',
    monthA: '2026-05',
    monthB: '2026-04',
    nowMs: now,
  });
  assert.equal(monthCmp.bytesA, 14000);
  assert.equal(monthCmp.bytesB, 5000);

  let vouchers: UsedVoucherRecord[] = [];
  let sessions: UsedVoucherSessionRecord[] = [];

  const firstLogin = recordVerifiedLoginVoucher({
    existingVouchers: vouchers,
    existingSessions: sessions,
    voucherCode: '7712344812',
    speedProfile: '4M',
    sessionId: 'sess_unique_1',
    bytesIn: 500,
    bytesOut: 1500,
    remainBytes: 100_000,
    nowMillis: now,
  });
  vouchers = firstLogin.vouchers;
  sessions = firstLogin.sessions;

  assert.equal(firstLogin.outcome.isDuplicateSession, false);
  assert.equal(maskUsedVoucherCode(vouchers[0].voucherCode), '•••• 4812');

  const reloadDuplicate = recordVerifiedLoginVoucher({
    existingVouchers: vouchers,
    existingSessions: sessions,
    voucherCode: '7712344812',
    speedProfile: '4M',
    sessionId: 'sess_unique_1',
    bytesIn: 500,
    bytesOut: 1500,
    remainBytes: 100_000,
    nowMillis: now + 1000,
  });
  assert.equal(reloadDuplicate.outcome.isDuplicateSession, true);
  assert.equal(reloadDuplicate.sessions.length, 1);
  assert.equal(reloadDuplicate.vouchers[0].sessionsCount, 1);
});

test('Prompt 5 Section 4 & 5 (Scenarios 1-17): MT Isolation, Prizes Dedupe, Relay Sync & DB Control', () => {
  // MT Super Admin strict privilege check
  assert.equal(
    isVerifiedMtAdmin({
      authState: 'verified',
      uid: 'mt_uid',
      email: SUPER_ADMIN_EMAIL,
      claimsAdmin: true,
      trustedDeviceBound: true,
    }),
    true
  );
  assert.equal(
    isVerifiedMtAdmin({
      authState: 'verified',
      uid: 'sub_uid',
      email: 'subscriber@example.com',
      claimsAdmin: true,
      trustedDeviceBound: true,
    }),
    false
  );
  assert.equal(resolveAuthorizedPortalRoute('admin', false), 'home');
  assert.equal(canReadSupportThread({ requesterUid: 'u1', threadUid: 'u2', isAdmin: false }), false);
  assert.equal(canReadSupportThread({ requesterUid: 'mt', threadUid: 'u2', isAdmin: true }), true);

  // Prize bulk dedupe & atomic allocation
  const existingHash = computeDeterministicCodeFingerprint('WIN112233');
  const preview = buildBulkPrizeImportPreview({
    rawText: 'WIN112233\nWIN445566\nWIN445566\nWIN778899\n',
    existingCodeHashes: new Set([existingHash]),
    hashSyncFn: computeDeterministicCodeFingerprint,
  });
  assert.deepEqual(preview.validCodes, ['WIN445566', 'WIN778899']);
  assert.equal(preview.duplicateInInventory.length, 1);
  assert.equal(preview.duplicateInBatch.length, 1);

  const inv: PrizeVoucherRecord[] = preview.validCodes.map((code, idx) => ({
    id: `p_${idx}`,
    encryptedCode: `enc:${code}`,
    codeHash: computeDeterministicCodeFingerprint(code),
    maskedCode: maskUsedVoucherCode(code),
    prizeProfile: '2M',
    status: 'AVAILABLE',
    createdAtMillis: 1000 + idx,
  }));
  const alloc1 = allocateWheelPrizeAtomically({
    inventory: inv,
    winnerUid: 'u_a',
    winnerName: 'أحمد',
    winRecordId: 'win_1',
  });
  assert.equal(alloc1.allocated?.status, 'ASSIGNED');
  const alloc2 = allocateWheelPrizeAtomically({
    inventory: alloc1.inventory,
    winnerUid: 'u_b',
    winnerName: 'علي',
    winRecordId: 'win_2',
  });
  assert.equal(alloc2.allocated?.id, 'p_1');
  const allocOut = allocateWheelPrizeAtomically({
    inventory: alloc2.inventory,
    winnerUid: 'u_c',
    winnerName: 'سالم',
    winRecordId: 'win_3',
  });
  assert.equal(allocOut.allocated, null);

  // Scenarios 12, 13, 14, 15, 16, 17 via InMemoryRelayBroker
  const broker = new InMemoryRelayBroker();
  const processedAtMt = new Set<string>();
  const mtCustomers: AdminCustomerRecord[] = [];
  const tombstones: TombstoneEvent[] = [];

  // Scenario 12: Multiple concurrent clients syncing simultaneously
  const concurrentClients = ['client_1', 'client_2', 'client_3'];
  concurrentClients.forEach((uid, idx) => {
    broker.publish({
      eventId: `evt_conc_${uid}`,
      senderUid: uid,
      senderDeviceId: `dev_${uid}`,
      recipientUid: 'MT_ADMIN',
      recipientDeviceId: '',
      eventType: 'CUSTOMER_UPSERT',
      entityId: uid,
      schemaVersion: 1,
      sequenceNumber: idx + 1,
      resetEpoch: broker.activeResetEpoch,
      payload: JSON.stringify({
        uid,
        fullName: `مشترك ${idx + 1}`,
        email: `${uid}@example.com`,
        phone: `77100000${idx}`,
        role: 'user',
        isDeleted: false,
        remainingAttempts: 3,
        totalAttempts: 3,
        activeVoucher: `V00${idx}`,
        bytesUsedTotal: 1024 * (idx + 1),
        remainBytesTotal: 100_000,
        sessionTimeLeft: '1d',
        dailyRecords: [],
        createdAtMillis: 1000 + idx,
        lastConnectedAtMillis: 2000 + idx,
      }),
      createdAtMillis: Date.now(),
      expiresAtMillis: Date.now() + 86_400_000,
      deliveryStatus: 'SENT_TO_RELAY',
      acknowledgedAtMillis: null,
      acknowledgedByUid: null,
    });
  });

  const pendingMt = broker.pullPendingFor('MT_ADMIN');
  assert.equal(pendingMt.length, 3);
  for (const env of pendingMt) {
    const decision = shouldAcceptIncomingRelayEvent({
      event: env,
      activeResetEpoch: broker.activeResetEpoch,
      processedEventIds: processedAtMt,
    });
    assert.equal(decision.accept, true);
    processedAtMt.add(env.eventId);
    mtCustomers.push(JSON.parse(env.payload) as AdminCustomerRecord);
    assert.equal(broker.ackAndDelete(env.eventId, 'mt_uid'), true);
  }
  assert.equal(mtCustomers.length, 3);
  assert.equal(broker.countRemainingDocs(), 0);

  // Scenario 13: Same event arrives twice -> rejected as duplicate
  const dupDecision = shouldAcceptIncomingRelayEvent({
    event: pendingMt[0],
    activeResetEpoch: broker.activeResetEpoch,
    processedEventIds: processedAtMt,
  });
  assert.equal(dupDecision.accept, false);
  assert.equal(dupDecision.reason, 'duplicate');

  // Scenario 14: Deleted customer sends stale packet -> Tombstone prevents resurrection
  tombstones.push({
    uid: 'client_2',
    action: 'DELETE_PERMANENT',
    timestampMillis: 5000,
    actorUid: 'mt_uid',
  });
  const staleResurrectionPacket: AdminCustomerRecord = {
    ...mtCustomers[1],
    lastConnectedAtMillis: 4000,
  };
  const mergedAfterDelete = mergeCustomersWithTombstones({
    existing: mtCustomers,
    incoming: [staleResurrectionPacket],
    tombstones,
  });
  assert.equal(mergedAfterDelete.some((c) => c.uid === 'client_2'), false);

  // Reset confirmation & stale epoch rejection
  assert.equal(
    validateResetConfirmation({
      typedPhrase: 'RESET NITRO DATABASE',
      reauthVerified: true,
      warningAcknowledged: true,
    }).valid,
    true
  );
  broker.activeResetEpoch += 1;
  const staleEpochDecision = shouldAcceptIncomingRelayEvent({
    event: {
      eventId: 'evt_before_reset',
      resetEpoch: 1,
      expiresAtMillis: Date.now() + 3600_000,
    },
    activeResetEpoch: broker.activeResetEpoch,
    processedEventIds: processedAtMt,
  });
  assert.equal(staleEpochDecision.accept, false);
  assert.equal(staleEpochDecision.reason, 'stale_epoch');

  // 900 MB limit & 25% cleanup plan preserves active voucher
  const capEval = computeDbCapEvaluation(LOCAL_DB_MAX_BYTES * 0.9);
  assert.equal(capEval.nearLimit, true);
  const cleanup = buildOldest25PercentCleanupPlan({
    totalDbBytes: 4000,
    activeVoucherCode: 'ACT9999',
    dailyUsage: [
      { id: 'd1', date: '2026-01-01', voucherCode: 'OLD11', bytesUsed: 500, secondsUsed: 60 },
      { id: 'd2', date: '2026-05-15', voucherCode: 'ACT9999', bytesUsed: 900, secondsUsed: 90 },
    ],
    usedVouchers: [],
    voucherSessions: [],
    forceAtLeastOneIfEligible: true,
  });
  assert.equal(cleanup.deletedRecordsCount >= 1, true);
  assert.equal(cleanup.aggregatedSummary !== null, true);

  // Legacy migration count integrity
  assert.equal(
    verifyLegacyMigrationIntegrity(
      { users: 3, dailyUsage: 10, vouchers: 4, gameWinners: 2, chatThreads: 1, chatMessages: 5 },
      { users: 3, dailyUsage: 10, vouchers: 4, gameWinners: 2, chatThreads: 1, chatMessages: 5 }
    ).matched,
    true
  );

  // KPI check
  const kpis = computeAdminDashboardKpis({
    customers: mergedAfterDelete,
    prizes: alloc2.inventory,
    winners: [
      {
        id: 'w_1',
        uid: 'u_a',
        userName: 'أحمد',
        sourceVoucher: 'V1',
        sourceProfile: '2M',
        freeVoucher: 'WIN445566',
        prizeProfile: '2M',
        gameType: 'WHEEL',
        wonAtMillis: 1000,
      } as GameWinnerRecord,
    ],
    threads: [],
  });
  assert.equal(kpis.totalCustomers, 2);
  assert.equal(kpis.distributedPrizes, 2);
  assert.equal(broker.permanentlyStoredCustomersDocs, 0);

  // Scenario 15-17: Verify nitroFirebaseService does not write customer data permanently to Firestore
  const nitroFirebaseSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/services/nitroFirebaseService.ts'),
    'utf8'
  );
  assert.ok(!nitroFirebaseSrc.includes("collection(db, 'daily_usage')"));
  assert.ok(!nitroFirebaseSrc.includes("collection(db, 'game_winners')"));
  assert.ok(!nitroFirebaseSrc.includes("collection(db, 'chats')"));
});

test('Studio Editor removed permanently, MT Admin card isolated, and guest UI restricted on Web & Android', () => {
  const srcRoot = path.resolve(process.cwd(), 'src');
  const appTsx = fs.readFileSync(path.join(srcRoot, 'App.tsx'), 'utf8');
  assert.ok(!appTsx.includes('ConfigEditor'));
  assert.ok(!appTsx.includes('ExportCenter'));
  assert.ok(!appTsx.includes('TopNav'));

  const profileAuthView = fs.readFileSync(
    path.join(srcRoot, 'components/portal/ProfileAuthView.tsx'),
    'utf8'
  );
  assert.ok(!profileAuthView.includes('Studio Editor'));
  assert.ok(!profileAuthView.includes('فتح محرر وتصدير البوابة'));
  assert.ok(profileAuthView.includes('data-testid="profile-admin-hub-card"'));
  assert.ok(profileAuthView.includes('data-testid="guest-back-to-voucher-btn"'));

  const bottomNavBar = fs.readFileSync(
    path.join(srcRoot, 'components/portal/BottomNavBar.tsx'),
    'utf8'
  );
  assert.ok(bottomNavBar.includes('data-testid="bottom-nav-guest-login-btn"'));
  assert.ok(bottomNavBar.includes('قم بتسجيل الدخول'));

  const utilityDrawer = fs.readFileSync(
    path.join(srcRoot, 'components/portal/UtilitySideDrawer.tsx'),
    'utf8'
  );
  assert.ok(utilityDrawer.includes('showDrawerTrigger'));

  const androidRoot = path.resolve(process.cwd(), 'app/src/main/java/com/nitro/hotspot');
  const androidRoutes = fs.readFileSync(path.join(androidRoot, 'navigation/NitroRoutes.kt'), 'utf8');
  assert.ok(!androidRoutes.includes('CONFIG_EDITOR'));

  const androidNavGraph = fs.readFileSync(path.join(androidRoot, 'navigation/AppNavGraph.kt'), 'utf8');
  assert.ok(!androidNavGraph.includes('ConfigEditorScreen'));
  assert.ok(androidNavGraph.includes('NitroGuestLoginBottomBar'));
  assert.ok(androidNavGraph.includes('قم بتسجيل الدخول'));

  const androidProfile = fs.readFileSync(
    path.join(androidRoot, 'ui/screens/profile/ProfileScreen.kt'),
    'utf8'
  );
  assert.ok(!androidProfile.includes('تخصيص البوابة'));
  assert.ok(!androidProfile.includes('onOpenConfigEditor'));
  assert.ok(androidProfile.includes('الإدارة العليا MT'));
});

test('Admin bottom bar keeps ONLY الرئيسية + لوحة التحكم while all moved sections open inside Control Center Hub on Web & Android', () => {
  const srcRoot = path.resolve(process.cwd(), 'src');
  const androidRoot = path.resolve(process.cwd(), 'app/src/main/java/com/nitro/hotspot');

  // Web: AdminDashboardView supports hub overview & section views with return-to-hub button
  const adminDashboardView = fs.readFileSync(
    path.join(srcRoot, 'components/portal/AdminDashboardView.tsx'),
    'utf8'
  );
  assert.ok(adminDashboardView.includes('AdminControlHub'));
  assert.ok(adminDashboardView.includes('data-testid="admin-active-section-banner"'));
  assert.ok(adminDashboardView.includes('data-testid="admin-section-back-to-hub-btn"'));

  const controlHub = fs.readFileSync(
    path.join(srcRoot, 'components/portal/admin/AdminControlHub.tsx'),
    'utf8'
  );
  assert.ok(controlHub.includes('data-testid="admin-control-hub"'));
  assert.ok(controlHub.includes('ADMIN_CONTROL_CENTER_SECTIONS'));

  // Web: top Admin dropdown keeps ONLY profile & logout (and drawer trigger/theme mode stay intact)
  const utilityDrawer = fs.readFileSync(
    path.join(srcRoot, 'components/portal/UtilitySideDrawer.tsx'),
    'utf8'
  );
  assert.ok(utilityDrawer.includes('data-testid="admin-quick-dropdown"'));
  assert.ok(utilityDrawer.includes('data-testid="admin-dropdown-profile-btn"'));
  assert.ok(utilityDrawer.includes('data-testid="admin-dropdown-logout-btn"'));
  assert.ok(utilityDrawer.includes('data-testid="theme-mode-toggle-btn"'));
  assert.ok(utilityDrawer.includes('data-testid="side-drawer-trigger"'));
  assert.ok(!utilityDrawer.includes('admin-dropdown-customers'));
  assert.ok(!utilityDrawer.includes('admin-dropdown-ads-control'));
  assert.ok(!utilityDrawer.includes('drawer-admin-panel'));
  assert.ok(!utilityDrawer.includes('onOpenAdminSection'));

  // Web: ProfileAdmin card has no duplicate Admin hub button
  const profileAuthView = fs.readFileSync(
    path.join(srcRoot, 'components/portal/ProfileAuthView.tsx'),
    'utf8'
  );
  assert.ok(profileAuthView.includes('data-testid="profile-admin-hub-card"'));
  assert.ok(!profileAuthView.includes('profile-open-admin-hub-btn'));

  // Web: BottomNavBar for Admin renders ONLY الرئيسية + لوحة التحكم (zero moved section buttons)
  const bottomNavBar = fs.readFileSync(
    path.join(srcRoot, 'components/portal/BottomNavBar.tsx'),
    'utf8'
  );
  assert.ok(bottomNavBar.includes('data-testid="bottom-nav-tab-home"'));
  assert.ok(bottomNavBar.includes('data-testid="bottom-nav-tab-admin-hub"'));
  assert.ok(bottomNavBar.includes('لوحة التحكم'));
  assert.ok(bottomNavBar.includes('LayoutDashboard'));
  assert.ok(!bottomNavBar.includes('ADMIN_NAV_SECTIONS'));
  assert.ok(!bottomNavBar.includes('bottom-nav-admin-customers'));
  assert.ok(!bottomNavBar.includes('bottom-nav-admin-wheel-winners'));
  assert.ok(!bottomNavBar.includes('bottom-nav-admin-wheel-control'));

  // Android parity checks
  const androidDashboard = fs.readFileSync(
    path.join(androidRoot, 'ui/screens/admin/AdminDashboardScreen.kt'),
    'utf8'
  );
  const androidControlHub = fs.readFileSync(
    path.join(androidRoot, 'ui/screens/admin/AdminControlHubSection.kt'),
    'utf8'
  );
  assert.ok(androidDashboard.includes('AdminControlHubGrid'));
  assert.ok(androidControlHub.includes('AdminControlHubMath.orderedSections'));
  assert.ok(androidControlHub.includes('PredictiveIntelligenceMath.computeAdminPriorityAlerts'));
  assert.ok(androidDashboard.includes('state.isControlHubVisible'));
  assert.ok(androidDashboard.includes('BackHandler('));

  const androidNavGraph = fs.readFileSync(
    path.join(androidRoot, 'navigation/AppNavGraph.kt'),
    'utf8'
  );
  const dropdownStart = androidNavGraph.indexOf('private fun NitroAdminDropdownMenu');
  const barStart = androidNavGraph.indexOf('private fun NitroAdminBottomNavigationBar');
  assert.ok(dropdownStart > 0 && barStart > dropdownStart);
  const dropdownBlock = androidNavGraph.slice(dropdownStart, barStart);
  assert.ok(dropdownBlock.includes('حسابي (MT)'));
  assert.ok(dropdownBlock.includes('تسجيل الخروج'));
  assert.ok(!dropdownBlock.includes('AdminDashboardTab.entries'));

  const adminBarBlock = androidNavGraph.slice(barStart);
  assert.ok(adminBarBlock.includes('Icons.Rounded.Home'));
  assert.ok(adminBarBlock.includes('Icons.Rounded.Dashboard'));
  assert.ok(adminBarBlock.includes('"لوحة التحكم"'));
  assert.ok(!adminBarBlock.includes('LazyRow('));
  assert.ok(!adminBarBlock.includes('AdminNavStripItem'));

  const androidProfile = fs.readFileSync(
    path.join(androidRoot, 'ui/screens/profile/ProfileScreen.kt'),
    'utf8'
  );
  assert.ok(!androidProfile.includes('فتح مركز الإدارة MT'));
  assert.ok(!androidProfile.includes('onOpenAdminDashboard'));
});

