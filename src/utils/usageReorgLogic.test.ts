import test from 'node:test';
import assert from 'node:assert/strict';
import type { DailyUsagePoint, UsedVoucherRecord, UsedVoucherSessionRecord } from '../types/nitroFeatures.ts';
import {
  computeUnifiedUsageComparison,
  computeUsageSummaryStats,
  filterAndSortUsedVouchers,
  filterVoucherUsageBreakdown,
  maskUsedVoucherCode,
  recordVerifiedLoginVoucher,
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
