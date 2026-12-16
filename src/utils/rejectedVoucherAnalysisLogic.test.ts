import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeRejectedVoucherUsage,
  archiveRejectedReportCopy,
  classifyVoucherExpirationReason,
  computeVoucherAccountShares,
} from './rejectedVoucherAnalysisLogic';
import type {
  DailyUsagePoint,
  UsedVoucherRecord,
  UsedVoucherSessionRecord,
  VoucherGuardAccountUsageRecord,
} from '../types/nitroFeatures';

test('classifyVoucherExpirationReason detects quota exhausted, time expired, and validity expired from MikroTik errors and telemetry', () => {
  const qRes = classifyVoucherExpirationReason({
    mikrotikRawError: 'لقد انتهى رصيد هذا الكرت',
  });
  assert.equal(qRes.reason, 'QUOTA_EXHAUSTED');
  assert.equal(qRes.titleAr, 'انتهى رصيده');

  const tRes = classifyVoucherExpirationReason({
    mikrotikRawError: 'uptime limit reached',
  });
  assert.equal(tRes.reason, 'TIME_EXPIRED');
  assert.equal(tRes.titleAr, 'انتهت مدته');

  const vRes = classifyVoucherExpirationReason({
    mikrotikRawError: 'لقد انتهى صلاحية هذا الكرت',
  });
  assert.equal(vRes.reason, 'VALIDITY_EXPIRED');
  assert.equal(vRes.titleAr, 'انتهت صلاحيته');

  // Telemetry fallback when router returns generic invalid message for locally exhausted card
  const fallbackRes = classifyVoucherExpirationReason({
    mikrotikRawError: 'invalid username or password',
    usedVoucher: {
      id: 'uv_1',
      voucherCode: '55443322',
      maskedCode: '•••• 3322',
      packageName: '2GB',
      speedProfile: '4M',
      status: 'EXHAUSTED',
      firstLoginAtMillis: 1000,
      lastUsedAtMillis: 2000,
      downloadBytesUsed: 1900,
      uploadBytesUsed: 100,
      totalBytesUsed: 2000,
      remainBytes: 0,
      sessionsCount: 2,
    },
  });
  assert.equal(fallbackRes.reason, 'QUOTA_EXHAUSTED');
});

test('computeVoucherAccountShares computes exact percentages summing to 100% without double-counting', () => {
  const cloudUsages: VoucherGuardAccountUsageRecord[] = [
    {
      uid: 'uid_owner',
      voucherHash: '1111222233334444',
      accountName: 'أحمد محمد',
      bytesUsed: 700_000,
      secondsUsed: 1200,
      remainBytes: 300_000,
      sessionsCount: 2,
      lastUsedAtMillis: 5000,
      updatedAtMillis: 5000,
    },
    {
      uid: 'uid_other',
      voucherHash: '1111222233334444',
      accountName: 'سالم علي',
      bytesUsed: 300_000,
      secondsUsed: 600,
      remainBytes: 0,
      sessionsCount: 1,
      lastUsedAtMillis: 6000,
      updatedAtMillis: 6000,
    },
  ];

  const shares = computeVoucherAccountShares({
    voucherCode: '11223344',
    currentUid: 'uid_owner',
    currentAccountName: 'أحمد محمد',
    currentUserBytes: 700_000,
    currentUserSeconds: 1200,
    currentUserLastUsedAtMillis: 5000,
    cloudAccountUsages: cloudUsages,
  });

  assert.equal(shares.length, 2);
  assert.equal(shares[0].accountName, 'أحمد محمد');
  assert.equal(shares[0].percentOfTotal, 70);
  assert.equal(shares[1].accountName, 'سالم علي');
  assert.equal(shares[1].percentOfTotal, 30);
  assert.equal(
    shares.reduce((s, x) => s + x.percentOfTotal, 0),
    100
  );
});

test('analyzeRejectedVoucherUsage builds daily history, reason, cross-account shares, and archives cleanly', () => {
  const usedVouchers: UsedVoucherRecord[] = [
    {
      id: 'uv_2',
      voucherCode: '77889900',
      maskedCode: '•••• 9900',
      packageName: 'باقة 1 جيجا',
      speedProfile: '4M',
      status: 'EXHAUSTED',
      firstLoginAtMillis: 1_700_000_000_000,
      lastUsedAtMillis: 1_700_100_000_000,
      downloadBytesUsed: 600_000_000,
      uploadBytesUsed: 50_000_000,
      totalBytesUsed: 650_000_000,
      remainBytes: 0,
      sessionsCount: 2,
    },
  ];
  const dailyRecords: DailyUsagePoint[] = [
    {
      date: '2026-12-10',
      voucherCode: '77889900',
      bytesUsed: 400_000_000,
      rxBytes: 370_000_000,
      txBytes: 30_000_000,
      secondsUsed: 3600,
    },
    {
      date: '2026-12-11',
      voucherCode: '77889900',
      bytesUsed: 250_000_000,
      rxBytes: 230_000_000,
      txBytes: 20_000_000,
      secondsUsed: 1800,
    },
  ];
  const sessions: UsedVoucherSessionRecord[] = [
    {
      sessionId: 's1',
      voucherCode: '77889900',
      loginAtMillis: Date.UTC(2026, 11, 10, 8, 0, 0),
      endedAtMillis: Date.UTC(2026, 11, 10, 9, 0, 0),
      downloadBytes: 370_000_000,
      uploadBytes: 30_000_000,
      bytesUsed: 400_000_000,
      durationSeconds: 3600,
      speedProfile: '4M',
    },
  ];

  const report = analyzeRejectedVoucherUsage({
    voucherCode: '77889900',
    mikrotikRawError: 'لقد انتهى رصيد هذا الكرت',
    currentUid: 'u_me',
    currentAccountName: 'صلاح',
    usedVouchers,
    voucherSessions: sessions,
    dailyUsageRecords: dailyRecords,
    cloudAccountUsages: [
      {
        uid: 'u_other',
        voucherHash: 'aabbccddeeff0011',
        accountName: 'ياسر',
        bytesUsed: 350_000_000,
        secondsUsed: 2400,
        remainBytes: 0,
        sessionsCount: 1,
        lastUsedAtMillis: 1_700_120_000_000,
        updatedAtMillis: 1_700_120_000_000,
      },
    ],
    nowMillis: 99999,
  });

  assert.ok(report);
  assert.equal(report.previouslyUsedByCurrentUser, true);
  assert.equal(report.expirationReason, 'QUOTA_EXHAUSTED');
  assert.equal(report.otherAccountsUsed, true);
  assert.equal(report.dailyUsageHistory.length, 2);
  assert.equal(report.dailyUsageHistory[0].dateYmd, '2026-12-11');
  assert.equal(report.accountShares.length, 2);
  assert.equal(
    report.accountShares.reduce((s, x) => s + x.percentOfTotal, 0),
    100
  );

  const archived = archiveRejectedReportCopy(report, 123456);
  assert.equal(archived.archivedToMultiUseAtMillis, 123456);

  // Unknown never-used code returns null so generic error shows cleanly
  const unknown = analyzeRejectedVoucherUsage({
    voucherCode: '00000000',
    mikrotikRawError: 'invalid username or password',
    currentUid: 'u_me',
    currentAccountName: 'صلاح',
    usedVouchers,
    voucherSessions: sessions,
    dailyUsageRecords: dailyRecords,
  });
  assert.equal(unknown, null);

  // Open/unlimited voucher (hasDataQuota=false, remainBytes=0) rejected without traffic-limit error must NOT report QUOTA_EXHAUSTED
  const openUsedVoucher: UsedVoucherRecord = {
    id: 'uv_open1',
    voucherCode: 'OPEN7711',
    maskedCode: '•••• 7711',
    packageName: 'مفتوح',
    speedProfile: '8M',
    status: 'ENDED',
    firstLoginAtMillis: 1_700_000_000_000,
    lastUsedAtMillis: 1_700_100_000_000,
    totalBytesUsed: 450_000_000,
    downloadBytesUsed: 410_000_000,
    uploadBytesUsed: 40_000_000,
    remainBytes: 0,
    hasDataQuota: false,
    sessionsCount: 2,
  };
  const openReport = analyzeRejectedVoucherUsage({
    voucherCode: 'OPEN7711',
    mikrotikRawError: 'no valid profile found',
    currentUid: 'u_me',
    currentAccountName: 'صلاح',
    usedVouchers: [openUsedVoucher],
    voucherSessions: [],
    dailyUsageRecords: [],
    nowMillis: 1_700_200_000_000,
  });
  assert.ok(openReport);
  assert.equal(openReport.hasDataQuota, false);
  assert.notEqual(openReport.expirationReason, 'QUOTA_EXHAUSTED');
  assert.equal(openReport.expirationReason, 'VALIDITY_EXPIRED');
});
