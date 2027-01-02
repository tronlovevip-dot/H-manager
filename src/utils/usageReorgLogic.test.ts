import test from 'node:test';
import assert from 'node:assert/strict';
import type { DailyUsagePoint, UsedVoucherRecord, UsedVoucherSessionRecord } from '../types/nitroFeatures.ts';
import {
  computeUnifiedUsageComparison,
  computeUsageSummaryStats,
  filterAndSortUsedVouchers,
  filterVoucherUsageBreakdown,
  maskUsedVoucherCode,
  mergeLiveSessionTelemetry,
  recordVerifiedLoginVoucher,
  resolveCumulativeVoucherUsage,
  resolveGatewaySessionTransition,
  resolvePriorVoucherUsageBaseline,
  usedVoucherStatusArabicLabel,
} from './usageReorgLogic.ts';

const NOW = new Date('2026-11-20T12:00:00Z').getTime();

const SAMPLE_USAGE: DailyUsagePoint[] = [
  { date: '2026-11-20', voucherCode: '11223344', bytesUsed: 500_000_000, secondsUsed: 3600, rxBytes: 420_000_000, txBytes: 80_000_000 },
  { date: '2026-11-19', voucherCode: '11223344', bytesUsed: 300_000_000, secondsUsed: 1800, rxBytes: 250_000_000, txBytes: 50_000_000 },
  { date: '2026-11-18', voucherCode: '99887766', bytesUsed: 200_000_000, secondsUsed: 1200, rxBytes: 160_000_000, txBytes: 40_000_000 },
  { date: '2026-11-12', voucherCode: '99887766', bytesUsed: 400_000_000, secondsUsed: 2400, rxBytes: 350_000_000, txBytes: 50_000_000 },
  { date: '2026-10-15', voucherCode: '55443322', bytesUsed: 900_000_000, secondsUsed: 5400, rxBytes: 800_000_000, txBytes: 100_000_000 },
];

test('maskUsedVoucherCode masks middle/prefix leaving last 4 digits visible', () => {
  assert.equal(maskUsedVoucherCode('98774812'), '•••• 4812');
  assert.equal(maskUsedVoucherCode('WIN884120'), '•••• 4120');
  assert.equal(maskUsedVoucherCode(''), '••••');
});

test('computeUsageSummaryStats aggregates download, upload, unique vouchers, average, and previous delta', () => {
  const daily = computeUsageSummaryStats({
    records: SAMPLE_USAGE,
    period: 'daily',
    nowMs: NOW,
  });
  assert.equal(daily.totalBytes, 500_000_000);
  assert.equal(daily.downloadBytes, 420_000_000);
  assert.equal(daily.uploadBytes, 80_000_000);
  assert.equal(daily.vouchersCount, 1);
  assert.equal(daily.previousPeriodBytes, 300_000_000);
  assert.equal(daily.deltaBytes, 200_000_000);

  const weekly = computeUsageSummaryStats({
    records: SAMPLE_USAGE,
    period: 'weekly',
    nowMs: NOW,
  });
  assert.equal(weekly.totalBytes, 1_000_000_000);
  assert.equal(weekly.vouchersCount, 2);
  assert.equal(weekly.previousPeriodBytes, 400_000_000);
});

test('computeUnifiedUsageComparison handles all 4 modes accurately', () => {
  const dayRes = computeUnifiedUsageComparison({
    records: SAMPLE_USAGE,
    mode: 'day-vs-day',
    dayA: '2026-11-20',
    dayB: '2026-11-19',
    nowMs: NOW,
  });
  assert.equal(dayRes.bytesA, 500_000_000);
  assert.equal(dayRes.bytesB, 300_000_000);
  assert.equal(dayRes.deltaBytes, 200_000_000);

  const weekRes = computeUnifiedUsageComparison({
    records: SAMPLE_USAGE,
    mode: 'week-vs-week',
    nowMs: NOW,
  });
  assert.equal(weekRes.bytesA, 1_000_000_000);
  assert.equal(weekRes.bytesB, 400_000_000);

  const monthRes = computeUnifiedUsageComparison({
    records: SAMPLE_USAGE,
    mode: 'month-vs-month',
    monthA: '2026-11',
    monthB: '2026-10',
    nowMs: NOW,
  });
  assert.equal(monthRes.bytesA, 1_400_000_000);
  assert.equal(monthRes.bytesB, 900_000_000);

  const customRes = computeUnifiedUsageComparison({
    records: SAMPLE_USAGE,
    mode: 'custom',
    rangeA: { start: '2026-11-18', end: '2026-11-20' },
    rangeB: { start: '2026-11-10', end: '2026-11-15' },
    nowMs: NOW,
  });
  assert.equal(customRes.bytesA, 1_000_000_000);
  assert.equal(customRes.bytesB, 400_000_000);
});

test('recordVerifiedLoginVoucher deduplicates repeat calls for same sessionId and updates status cleanly', () => {
  const first = recordVerifiedLoginVoucher({
    existingVouchers: [],
    existingSessions: [],
    voucherCode: '98774812',
    speedProfile: '2M/4M',
    sessionId: 'sess-login-1',
    bytesIn: 1000,
    bytesOut: 4000,
    remainBytes: 500_000,
    nowMillis: NOW,
  });
  assert.equal(first.vouchers.length, 1);
  assert.equal(first.sessions.length, 1);
  assert.equal(first.outcome.isDuplicateSession, false);
  assert.equal(first.vouchers[0].maskedCode, '•••• 4812');

  const duplicateRetry = recordVerifiedLoginVoucher({
    existingVouchers: first.vouchers,
    existingSessions: first.sessions,
    voucherCode: '98774812',
    speedProfile: '2M/4M',
    sessionId: 'sess-login-1',
    bytesIn: 1000,
    bytesOut: 4000,
    remainBytes: 500_000,
    nowMillis: NOW + 2000,
  });
  assert.equal(duplicateRetry.outcome.isDuplicateSession, true);
  assert.equal(duplicateRetry.sessions.length, 1);
  assert.equal(duplicateRetry.vouchers[0].sessionsCount, 1);

  const secondVoucher = recordVerifiedLoginVoucher({
    existingVouchers: duplicateRetry.vouchers,
    existingSessions: duplicateRetry.sessions,
    voucherCode: '55112233',
    speedProfile: '4M/8M',
    sessionId: 'sess-login-2',
    bytesIn: 0,
    bytesOut: 0,
    remainBytes: 1_000_000,
    nowMillis: NOW + 10_000,
  });
  assert.equal(secondVoucher.vouchers.length, 2);
  const oldOne = secondVoucher.vouchers.find((v) => v.voucherCode === '98774812');
  const newOne = secondVoucher.vouchers.find((v) => v.voucherCode === '55112233');
  assert.equal(oldOne?.status, 'ENDED');
  assert.equal(newOne?.status, 'ACTIVE');
});

test('filterAndSortUsedVouchers and filterVoucherUsageBreakdown filter & sort accurately', () => {
  const vouchers: UsedVoucherRecord[] = [
    {
      id: 'uv_11223344',
      voucherCode: '11223344',
      maskedCode: '•••• 3344',
      packageName: '4M',
      speedProfile: '4M',
      status: 'ACTIVE',
      firstLoginAtMillis: NOW - 100_000,
      lastUsedAtMillis: NOW,
      totalBytesUsed: 800_000_000,
      downloadBytesUsed: 670_000_000,
      uploadBytesUsed: 130_000_000,
      remainBytes: 200_000_000,
      sessionsCount: 2,
    },
    {
      id: 'uv_99887766',
      voucherCode: '99887766',
      maskedCode: '•••• 7766',
      packageName: '2M',
      speedProfile: '2M',
      status: 'ENDED',
      firstLoginAtMillis: NOW - 864_000_000,
      lastUsedAtMillis: NOW - 172_800_000,
      totalBytesUsed: 600_000_000,
      downloadBytesUsed: 510_000_000,
      uploadBytesUsed: 90_000_000,
      remainBytes: 0,
      sessionsCount: 1,
    },
  ];
  const sessions: UsedVoucherSessionRecord[] = [
    {
      sessionId: 's1',
      voucherCode: '11223344',
      speedProfile: '4M',
      loginAtMillis: NOW - 5000,
      endedAtMillis: null,
      bytesUsed: 500_000_000,
      downloadBytes: 420_000_000,
      uploadBytes: 80_000_000,
      durationSeconds: 3600,
    },
  ];

  const byHighest = filterAndSortUsedVouchers(vouchers, {
    searchQuery: '',
    sortMode: 'highest-usage',
  });
  assert.equal(byHighest[0].voucherCode, '11223344');

  const searchResult = filterAndSortUsedVouchers(vouchers, {
    searchQuery: '7766',
    sortMode: 'newest',
  });
  assert.equal(searchResult.length, 1);

  const breakdown = filterVoucherUsageBreakdown({
    voucherCode: '11223344',
    records: SAMPLE_USAGE,
    sessions,
    period: 'weekly',
    nowMs: NOW,
  });
  assert.equal(breakdown.summary.totalBytes, 800_000_000);
  assert.equal(breakdown.sessions.length, 1);
});

test('mergeLiveSessionTelemetry advances live session, daily usage summary, used vouchers, and preserves same-day reconnect totals', () => {
  const todayKey = '2026-11-20';
  const initialLogin = recordVerifiedLoginVoucher({
    existingVouchers: [],
    existingSessions: [],
    voucherCode: '2018689993',
    speedProfile: '4M/8M',
    sessionId: 'sess_1',
    bytesIn: 2048,
    bytesOut: 60,
    remainBytes: 734_003_200,
    nowMillis: NOW,
  });

  const initialSession = {
    loggedIn: true,
    username: '2018689993',
    ip: '10.0.14.14',
    speedValue: '4M/8M',
    blockGoogleUpdates: false,
    bytesIn: 2048,
    bytesOut: 60,
    remainBytesTotal: 734_003_200,
    sessionTimeLeft: '2d0h0m0s',
    uptime: '0h0m1s',
  };

  const initialDaily: DailyUsagePoint[] = [
    {
      date: todayKey,
      voucherCode: '2018689993',
      bytesUsed: 2108,
      rxBytes: 60,
      txBytes: 2048,
      secondsUsed: 1,
    },
  ];

  // Poll 1: User downloads 42 MB and uploads 3 MB, remaining drops by 45 MB
  const poll1 = mergeLiveSessionTelemetry({
    currentSession: initialSession,
    snapshot: {
      username: '2018689993',
      ip: '10.0.14.14',
      bytesOut: 44_040_192,
      bytesIn: 3_145_728,
      remainBytesTotal: 686_817_280,
      uptime: '0h8m30s',
      sessionTimeLeft: '1d23h51m30s',
    },
    todayKey,
    activeSessionId: 'sess_1',
    lastWatermark: {
      sessionId: 'sess_1',
      voucherCode: '2018689993',
      rxBytes: 60,
      txBytes: 2048,
      secondsUsed: 1,
    },
    existingDailyRecords: initialDaily,
    existingVouchers: initialLogin.vouchers,
    existingSessions: initialLogin.sessions,
    uptimeSeconds: 510,
    nowMillis: NOW + 510_000,
  });

  assert.equal(poll1.hasUsageChanged, true);
  assert.equal(poll1.nextSession.bytesOut, 44_040_192);
  assert.equal(poll1.nextSession.bytesIn, 3_145_728);
  assert.equal(poll1.nextSession.remainBytesTotal, 686_817_280);
  assert.equal(poll1.nextDailyPoint.bytesUsed, 44_040_192 + 3_145_728);
  assert.equal(poll1.nextDailyPoint.secondsUsed, 510);
  assert.equal(poll1.nextVouchers[0].totalBytesUsed, 44_040_192 + 3_145_728);
  assert.equal(poll1.nextVouchers[0].remainBytes, 686_817_280);
  assert.equal(poll1.nextSessions[0].bytesUsed, 44_040_192 + 3_145_728);
  assert.equal(poll1.nextSessions[0].durationSeconds, 510);

  // Verify Usage Summary reflects the exact updated total instead of freezing at 1 MB
  const summaryAfterPoll1 = computeUsageSummaryStats({
    records: [poll1.nextDailyPoint],
    period: 'daily',
    nowMs: NOW + 510_000,
    usedVouchers: poll1.nextVouchers,
  });
  assert.equal(summaryAfterPoll1.totalBytes, 44_040_192 + 3_145_728);
  assert.equal(summaryAfterPoll1.downloadBytes, 44_040_192);
  assert.equal(summaryAfterPoll1.uploadBytes, 3_145_728);

  // Same-day reconnect (sess_2) where router resets session counters to 10 MB download / 1 MB upload:
  // Today's cumulative daily total must NOT regress backward!
  const poll2Reconnect = mergeLiveSessionTelemetry({
    currentSession: {
      ...poll1.nextSession,
      bytesOut: 0,
      bytesIn: 0,
      uptime: '0h0m0s',
    },
    snapshot: {
      username: '2018689993',
      ip: '10.0.14.14',
      bytesOut: 10_485_760,
      bytesIn: 1_048_576,
      remainBytesTotal: 675_282_944,
      uptime: '0h3m0s',
    },
    todayKey,
    activeSessionId: 'sess_2',
    lastWatermark: {
      sessionId: 'sess_2',
      voucherCode: '2018689993',
      rxBytes: 0,
      txBytes: 0,
      secondsUsed: 0,
    },
    existingDailyRecords: [poll1.nextDailyPoint],
    existingVouchers: poll1.nextVouchers,
    existingSessions: poll1.nextSessions,
    uptimeSeconds: 180,
    nowMillis: NOW + 900_000,
  });

  assert.equal(
    poll2Reconnect.nextDailyPoint.bytesUsed,
    44_040_192 + 3_145_728 + 10_485_760 + 1_048_576
  );
  assert.equal(poll2Reconnect.nextDailyPoint.secondsUsed, 510 + 180);
  assert.equal(poll2Reconnect.nextSession.remainBytesTotal, 675_282_944);
});

test('resolveGatewaySessionTransition transitions external isolated logins to status (with or without username), preserves peek, and handles voucher switch', () => {
  const loggedOutSession = {
    loggedIn: false,
    username: '',
    ip: '10.0.0.1',
    speedValue: '4M/8M',
    blockGoogleUpdates: false,
    bytesIn: 0,
    bytesOut: 0,
    remainBytesTotal: 0,
    sessionTimeLeft: '',
    uptime: '0h0m0s',
  };

  // 1) Isolated web login with voucher code (including Arabic-Indic numerals)
  const withCode = resolveGatewaySessionTransition({
    currentSession: loggedOutSession,
    snapshot: {
      loggedIn: true,
      username: '٢٠١٨٦٨٩٩٩٣',
      ip: '10.0.14.25',
      bytesIn: 1024,
      bytesOut: 4096,
      remainBytesTotal: 500_000_000,
    },
    existingVouchers: [],
    existingSessions: [],
    activeSessionId: '',
    nowMillis: NOW,
  });
  assert.equal(withCode.resolvedVoucher, '2018689993');
  assert.equal(withCode.becameLoggedIn, true);
  assert.equal(withCode.shouldTransitionToStatus, true);
  assert.equal(withCode.shouldSaveRecentVoucher, true);
  assert.equal(withCode.nextVouchers.length, 1);
  assert.equal(withCode.nextVouchers[0].voucherCode, '2018689993');
  assert.equal(withCode.nextVouchers[0].status, 'ACTIVE');

  // 2) Isolated web login where router omits username (e.g., standard template/trial/minimal JSON)
  const withoutCode = resolveGatewaySessionTransition({
    currentSession: loggedOutSession,
    snapshot: {
      loggedIn: true,
      ip: '10.0.14.30',
      bytesIn: 512,
      bytesOut: 2048,
      uptime: '0h2m10s',
    },
    existingVouchers: [],
    existingSessions: [],
    activeSessionId: '',
    nowMillis: NOW,
  });
  assert.equal(withoutCode.resolvedVoucher, '');
  assert.equal(withoutCode.becameLoggedIn, true);
  assert.equal(withoutCode.shouldTransitionToStatus, true);
  assert.equal(withoutCode.shouldSaveRecentVoucher, false);
  assert.ok(withoutCode.nextSessionId.startsWith('sess_gateway_'));

  const mergedNoUser = mergeLiveSessionTelemetry({
    currentSession: loggedOutSession,
    snapshot: {
      ip: '10.0.14.30',
      bytesIn: 512,
      bytesOut: 2048,
      uptime: '0h2m10s',
    },
    todayKey: '2026-11-20',
    activeSessionId: withoutCode.nextSessionId,
    lastWatermark: null,
    existingDailyRecords: [],
    existingVouchers: withoutCode.nextVouchers,
    existingSessions: withoutCode.nextSessions,
    uptimeSeconds: 130,
    nowMillis: NOW,
  });
  assert.equal(mergedNoUser.nextSession.loggedIn, true);
  assert.equal(mergedNoUser.nextSession.ip, '10.0.14.30');

  // 3) Already logged in on same voucher (user clicked header pill to peek at login) -> do NOT snap back
  const activeSession = {
    ...loggedOutSession,
    loggedIn: true,
    username: '2018689993',
    ip: '10.0.14.25',
  };
  const peekPoll = resolveGatewaySessionTransition({
    currentSession: activeSession,
    snapshot: {
      loggedIn: true,
      username: '2018689993',
      ip: '10.0.14.25',
    },
    existingVouchers: withCode.nextVouchers,
    existingSessions: withCode.nextSessions,
    activeSessionId: withCode.nextSessionId,
    nowMillis: NOW + 5000,
  });
  assert.equal(peekPoll.becameLoggedIn, false);
  assert.equal(peekPoll.voucherChanged, false);
  assert.equal(peekPoll.shouldTransitionToStatus, false);
  assert.equal(peekPoll.nextSessionId, withCode.nextSessionId);

  // 4) Already logged in on A, externally switched to B -> transition & open new session for B
  const switchedVoucher = resolveGatewaySessionTransition({
    currentSession: activeSession,
    snapshot: {
      loggedIn: true,
      username: '99887766',
      ip: '10.0.14.25',
      remainBytesTotal: 900_000_000,
    },
    existingVouchers: withCode.nextVouchers,
    existingSessions: withCode.nextSessions,
    activeSessionId: withCode.nextSessionId,
    nowMillis: NOW + 10_000,
  });
  assert.equal(switchedVoucher.voucherChanged, true);
  assert.equal(switchedVoucher.shouldTransitionToStatus, true);
  assert.equal(switchedVoucher.shouldSaveRecentVoucher, true);
  assert.notEqual(switchedVoucher.nextSessionId, withCode.nextSessionId);
  assert.equal(
    switchedVoucher.nextVouchers.find((v) => v.voucherCode === '99887766')?.status,
    'ACTIVE'
  );
  assert.equal(
    switchedVoucher.nextVouchers.find((v) => v.voucherCode === '2018689993')?.status,
    'ENDED'
  );
});

test('open unlimited voucher (hasUnlimitedData + hasUnlimitedTime) stays ACTIVE and heals previously poisoned EXHAUSTED status', () => {
  const todayKey = '2026-11-21';

  // Labels check
  assert.equal(usedVoucherStatusArabicLabel('ACTIVE', false), 'نشط');
  assert.equal(usedVoucherStatusArabicLabel('ENDED', false), 'مكتمل');
  assert.equal(usedVoucherStatusArabicLabel('EXHAUSTED', false), 'نشط');
  assert.equal(usedVoucherStatusArabicLabel('EXHAUSTED', true), 'مستنفد');

  // 1) Initial login on an open voucher (remainBytes=0, hasDataQuota=false, positive session usage)
  const loginOpen = recordVerifiedLoginVoucher({
    existingVouchers: [],
    existingSessions: [],
    voucherCode: 'OPEN9900',
    speedProfile: 'مفتوح',
    sessionId: 'sess_open_1',
    bytesIn: 256_000,
    bytesOut: 5_000_000,
    remainBytes: 0,
    hasDataQuota: false,
    nowMillis: NOW,
  });
  assert.equal(loginOpen.outcome.voucher.status, 'ACTIVE');
  assert.equal(loginOpen.outcome.voucher.hasDataQuota, false);

  // 2) Gateway transition + live telemetry poll with explicit unlimited flags must NEVER mark EXHAUSTED
  // Even if the existing record had been poisoned to EXHAUSTED previously, it must self-heal to ACTIVE.
  const poisonedVouchers = loginOpen.vouchers.map((v) => ({
    ...v,
    status: 'EXHAUSTED' as const,
  }));

  const mergedOpen = mergeLiveSessionTelemetry({
    currentSession: {
      loggedIn: true,
      username: 'OPEN9900',
      ip: '10.0.14.99',
      speedValue: 'مفتوح',
      blockGoogleUpdates: false,
      bytesIn: 256_000,
      bytesOut: 5_000_000,
      remainBytesTotal: 0,
      sessionTimeLeft: '',
      uptime: '0h10m0s',
      hasDataQuota: false,
      remainBytesKnown: true,
      timeLeftKnown: true,
    },
    snapshot: {
      username: 'OPEN9900',
      ip: '10.0.14.99',
      bytesIn: 1_200_000,
      bytesOut: 85_000_000,
      hasUnlimitedData: true,
      hasUnlimitedTime: true,
      uptime: '0h25m0s',
    },
    todayKey,
    activeSessionId: 'sess_open_1',
    lastWatermark: null,
    existingDailyRecords: [],
    existingVouchers: poisonedVouchers,
    existingSessions: loginOpen.sessions,
    uptimeSeconds: 1500,
    nowMillis: NOW + 900_000,
  });

  assert.equal(mergedOpen.nextSession.hasDataQuota, false);
  assert.equal(mergedOpen.nextSession.remainBytesTotal, 0);
  assert.equal(mergedOpen.nextSession.sessionTimeLeft, '');
  const updatedOpenVoucher = mergedOpen.nextVouchers.find(
    (v) => v.voucherCode === 'OPEN9900'
  );
  assert.equal(updatedOpenVoucher?.status, 'ACTIVE');
  assert.equal(updatedOpenVoucher?.hasDataQuota, false);
});

test('resolvePriorVoucherUsageBaseline and resolveCumulativeVoucherUsage resume previously used card usage instead of 0%', () => {
  const previousVoucher: UsedVoucherRecord = {
    id: 'uv_44556677',
    voucherCode: '44556677',
    maskedCode: '•••• 6677',
    packageName: '2M/4M',
    speedProfile: '2M/4M',
    status: 'ENDED',
    firstLoginAtMillis: NOW - 86_400_000,
    lastUsedAtMillis: NOW - 3_600_000,
    totalBytesUsed: 600_000_000,
    downloadBytesUsed: 520_000_000,
    uploadBytesUsed: 80_000_000,
    remainBytes: 400_000_000,
    initialTotalBytes: 1_000_000_000,
    sessionsCount: 2,
  };

  // Re-login on router where fresh session counters start at 0 but remainBytes is 400 MB
  const baseline = resolvePriorVoucherUsageBaseline({
    voucherCode: '44556677',
    currentBytesIn: 0,
    currentBytesOut: 0,
    currentRemainBytes: 400_000_000,
    existingVouchers: [previousVoucher],
    dailyRecords: [],
  });
  assert.equal(baseline.priorBytesOut, 520_000_000);
  assert.equal(baseline.priorBytesIn, 80_000_000);
  assert.equal(baseline.initialTotalBytes, 1_000_000_000);

  const cumulative = resolveCumulativeVoucherUsage({
    currentBytesIn: 5_000_000,
    currentBytesOut: 45_000_000,
    priorBytesIn: baseline.priorBytesIn,
    priorBytesOut: baseline.priorBytesOut,
    remainBytesTotal: 350_000_000,
    initialTotalBytes: baseline.initialTotalBytes,
    hasDataQuota: true,
  });
  assert.equal(cumulative.effectiveBytesOut, 565_000_000);
  assert.equal(cumulative.effectiveBytesIn, 85_000_000);
  assert.equal(cumulative.effectiveUsedBytes, 650_000_000);
  assert.equal(cumulative.effectiveTotalBytes, 1_000_000_000);
});

test('mergeLiveSessionTelemetry prevents cross-midnight / cross-week active session carryover into the new day bucket', () => {
  const fridayKey = '2026-12-04'; // End of Week 1
  const saturdayKey = '2026-12-05'; // Start of Week 2
  const fridayPoint: DailyUsagePoint = {
    date: fridayKey,
    voucherCode: 'WEEKROLL1',
    bytesUsed: 550_000_000,
    rxBytes: 500_000_000,
    txBytes: 50_000_000,
    secondsUsed: 7200,
  };
  const voucher: UsedVoucherRecord = {
    id: 'uv_WEEKROLL1',
    voucherCode: 'WEEKROLL1',
    maskedCode: '•••• OLL1',
    packageName: '4M/8M',
    speedProfile: '4M/8M',
    status: 'ACTIVE',
    firstLoginAtMillis: NOW - 7_200_000,
    lastUsedAtMillis: NOW - 60_000,
    totalBytesUsed: 550_000_000,
    downloadBytesUsed: 500_000_000,
    uploadBytesUsed: 50_000_000,
    remainBytes: 450_000_000,
    initialTotalBytes: 1_000_000_000,
    sessionsCount: 1,
  };
  const baseSession = {
    loggedIn: true,
    username: 'WEEKROLL1',
    ip: '10.0.14.25',
    speedValue: '4M/8M',
    blockGoogleUpdates: false,
    bytesOut: 500_000_000,
    bytesIn: 50_000_000,
    remainBytesTotal: 450_000_000,
    sessionTimeLeft: '10h',
    uptime: '2h0m0s',
    hasDataQuota: true,
    remainBytesKnown: true,
    timeLeftKnown: true,
  };

  // First poll after midnight (Saturday 00:05): router session counter grew by +20 MB DL / +2 MB UL
  const satTick1 = mergeLiveSessionTelemetry({
    currentSession: baseSession,
    snapshot: {
      username: 'WEEKROLL1',
      ip: '10.0.14.25',
      bytesOut: 520_000_000,
      bytesIn: 52_000_000,
      remainBytesTotal: 428_000_000,
      uptime: '2h5m0s',
    },
    todayKey: saturdayKey,
    activeSessionId: 'sess_cross_midnight',
    lastWatermark: {
      sessionId: 'sess_cross_midnight',
      voucherCode: 'WEEKROLL1',
      rxBytes: 500_000_000,
      txBytes: 50_000_000,
      secondsUsed: 7200,
    },
    existingDailyRecords: [fridayPoint],
    existingVouchers: [voucher],
    existingSessions: [],
    uptimeSeconds: 7500,
    nowMillis: NOW + 300_000,
  });

  // Saturday bucket must contain ONLY the new 22 MB delta, NOT Friday's 550 MB!
  assert.equal(satTick1.nextDailyPoint.date, saturdayKey);
  assert.equal(satTick1.nextDailyPoint.rxBytes, 20_000_000);
  assert.equal(satTick1.nextDailyPoint.txBytes, 2_000_000);
  assert.equal(satTick1.nextDailyPoint.bytesUsed, 22_000_000);
  assert.equal(satTick1.nextDailyPoint.secondsUsed, 300);
  // Meanwhile personal voucher lifetime total accurately reflects 572 MB
  assert.equal(satTick1.nextVouchers[0].totalBytesUsed, 572_000_000);

  // Second poll on Saturday (00:10): +15 MB DL / +1 MB UL
  const satTick2 = mergeLiveSessionTelemetry({
    currentSession: satTick1.nextSession,
    snapshot: {
      username: 'WEEKROLL1',
      ip: '10.0.14.25',
      bytesOut: 535_000_000,
      bytesIn: 53_000_000,
      remainBytesTotal: 412_000_000,
      uptime: '2h10m0s',
    },
    todayKey: saturdayKey,
    activeSessionId: 'sess_cross_midnight',
    lastWatermark: satTick1.nextWatermark,
    existingDailyRecords: [fridayPoint, satTick1.nextDailyPoint],
    existingVouchers: satTick1.nextVouchers,
    existingSessions: satTick1.nextSessions,
    uptimeSeconds: 7800,
    nowMillis: NOW + 600_000,
  });

  // Saturday bucket must now be 35 MB DL + 3 MB UL = 38 MB (still zero carryover from Friday!)
  assert.equal(satTick2.nextDailyPoint.rxBytes, 35_000_000);
  assert.equal(satTick2.nextDailyPoint.txBytes, 3_000_000);
  assert.equal(satTick2.nextDailyPoint.bytesUsed, 38_000_000);
  assert.equal(satTick2.nextDailyPoint.secondsUsed, 600);
  assert.equal(satTick2.nextVouchers[0].totalBytesUsed, 588_000_000);
});
