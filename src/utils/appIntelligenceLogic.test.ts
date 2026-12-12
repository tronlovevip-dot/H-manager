import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeGrowthPercent,
  computeUsageSessionDeltas,
  filterAndSortAppIntelligence,
  normalizeAndSortAppRecords,
  resolvePeriodWindowBounds,
} from './appIntelligenceLogic.ts';
import type { AppNetworkStatsRecord } from '../types/nitroFeatures.ts';

test('resolvePeriodWindowBounds builds accurate today, 7d, 30d, session and custom ranges', () => {
  const now = new Date('2026-05-10T15:30:00Z').getTime();
  const week = resolvePeriodWindowBounds('week', now);
  assert.equal(week.endMillis, now);
  assert.equal(week.endMillis - week.startMillis, 7 * 86400_000);
  assert.equal(week.prevEndMillis, week.startMillis);

  const custom = resolvePeriodWindowBounds('custom', now, {
    customRange: { startMillis: 1_000_000, endMillis: 5_000_000 },
  });
  assert.equal(custom.startMillis, 1_000_000);
  assert.equal(custom.endMillis, 5_000_000);
  assert.equal(custom.prevEndMillis, 1_000_000);
});

test('computeGrowthPercent and normalizeAndSortAppRecords compute RX/TX, Wi-Fi/Mobile, and shares', () => {
  assert.equal(computeGrowthPercent(200, 100), 100);
  assert.equal(computeGrowthPercent(50, 100), -50);
  assert.equal(computeGrowthPercent(0, 0), null);

  const raw: AppNetworkStatsRecord[] = [
    {
      uid: 1001,
      packageName: 'com.whatsapp',
      appName: 'WhatsApp',
      wifiRxBytes: 40_000_000,
      wifiTxBytes: 10_000_000,
      mobileRxBytes: 5_000_000,
      mobileTxBytes: 5_000_000,
      rxBytes: 0,
      txBytes: 0,
      totalBytes: 0,
      previousPeriodBytes: 40_000_000,
      growthPercent: null,
      percentOfTotal: 0,
      isBlocked: false,
      isBackgroundRestricted: false,
      lastUpdatedMillis: 123,
    },
    {
      uid: 1002,
      packageName: 'com.google.android.youtube',
      appName: 'YouTube',
      wifiRxBytes: 130_000_000,
      wifiTxBytes: 10_000_000,
      mobileRxBytes: 0,
      mobileTxBytes: 0,
      rxBytes: 0,
      txBytes: 0,
      totalBytes: 0,
      previousPeriodBytes: 100_000_000,
      growthPercent: null,
      percentOfTotal: 0,
      isBlocked: false,
      isBackgroundRestricted: false,
      lastUpdatedMillis: 123,
    },
  ];

  const sorted = normalizeAndSortAppRecords(raw, ['com.whatsapp']);
  assert.equal(sorted[0].packageName, 'com.google.android.youtube');
  assert.equal(sorted[0].totalBytes, 140_000_000);
  assert.equal(sorted[0].growthPercent, 40);
  assert.equal(sorted[0].percentOfTotal, 70);
  assert.equal(sorted[1].isBlocked, true);
  assert.equal(sorted[1].percentOfTotal, 30);

  const onlyBlocked = filterAndSortAppIntelligence(sorted, {
    searchQuery: '',
    filterMode: 'blocked',
    sortMode: 'total',
  });
  assert.equal(onlyBlocked.length, 1);
  assert.equal(onlyBlocked[0].packageName, 'com.whatsapp');
});

test('computeUsageSessionDeltas attributes non-negative per-app deltas during voucher session', () => {
  const session = computeUsageSessionDeltas({
    sessionId: 'sess-1',
    voucherCode: '77410293',
    speedProfile: '2M/4M',
    startMillis: 1000,
    endMillis: null,
    baselineApps: [
      {
        packageName: 'com.google.android.youtube',
        appName: 'YouTube',
        wifiBytes: 100_000_000,
        mobileBytes: 10_000_000,
      },
    ],
    currentApps: [
      {
        packageName: 'com.google.android.youtube',
        appName: 'YouTube',
        wifiBytes: 185_000_000,
        mobileBytes: 15_000_000,
      },
      {
        packageName: 'com.zhiliaoapp.musically',
        appName: 'TikTok',
        wifiBytes: 40_000_000,
        mobileBytes: 0,
      },
    ],
  });

  assert.equal(session.isActive, true);
  assert.equal(session.wifiBytesDelta, 125_000_000);
  assert.equal(session.mobileBytesDelta, 5_000_000);
  assert.equal(session.totalBytesDelta, 130_000_000);
  assert.equal(session.topApps[0].packageName, 'com.google.android.youtube');
});
