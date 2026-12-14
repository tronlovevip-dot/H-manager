import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildConsumingAppsChartModel,
  calculateRemainingTimeGaugeStats,
  mapUsagePeriodToWifiFilter,
  splitCompactRemainingTime,
} from './telemetryVisualsLogic';
import type { WifiAppUsageRecord } from './wifiUsageLogic';

test('mapUsagePeriodToWifiFilter maps daily, weekly, and monthly summary tabs accurately', () => {
  assert.equal(mapUsagePeriodToWifiFilter('daily'), 'today');
  assert.equal(mapUsagePeriodToWifiFilter('weekly'), '7d');
  assert.equal(mapUsagePeriodToWifiFilter('monthly'), '30d');
});

test('calculateRemainingTimeGaugeStats computes exact percentage, compact center display, and open unlimited mode', () => {
  const open = calculateRemainingTimeGaugeStats('', '1h20m0s');
  assert.equal(open.isOpenUnlimited, true);
  assert.equal(open.percentage, 100);
  assert.equal(open.primaryValue, 'مفتوح');
  assert.equal(open.tone, 'unlimited');

  // 3h remaining, 1h elapsed => 75% remaining
  const healthy = calculateRemainingTimeGaugeStats('3h0m0s', '1h0m0s');
  assert.equal(healthy.isOpenUnlimited, false);
  assert.equal(healthy.percentage, 75);
  assert.equal(healthy.primaryValue, '3');
  assert.equal(healthy.primaryUnit, 'ساعة');
  assert.equal(healthy.tone, 'healthy');

  // 10m remaining, 90m elapsed => 10% remaining (critical)
  const critical = calculateRemainingTimeGaugeStats('10m0s', '1h30m0s');
  assert.equal(critical.percentage, 10);
  assert.equal(critical.primaryValue, '10');
  assert.equal(critical.primaryUnit, 'دقيقة');
  assert.equal(critical.tone, 'critical');

  // Multi-day voucher
  const multiDay = splitCompactRemainingTime(2 * 86400 + 5 * 3600);
  assert.equal(multiDay.primaryValue, '2');
  assert.equal(multiDay.primaryUnit, 'أيام');
  assert.equal(multiDay.compactDetailAr, 'و 5 ساعة');
});

test('buildConsumingAppsChartModel sorts top apps, groups overflow into other bucket, and computes ring segments', () => {
  const sampleApps: WifiAppUsageRecord[] = [
    {
      uid: 101,
      appName: 'YouTube',
      packageName: 'com.google.android.youtube',
      rxBytes: 300 * 1024 * 1024,
      txBytes: 20 * 1024 * 1024,
      totalBytes: 320 * 1024 * 1024,
      percentOfTotal: 50,
      iconDataUrl: null,
    },
    {
      uid: 102,
      appName: 'TikTok',
      packageName: 'com.zhiliaoapp.musically',
      rxBytes: 150 * 1024 * 1024,
      txBytes: 10 * 1024 * 1024,
      totalBytes: 160 * 1024 * 1024,
      percentOfTotal: 25,
      iconDataUrl: null,
    },
    {
      uid: 103,
      appName: 'WhatsApp',
      packageName: 'com.whatsapp',
      rxBytes: 60 * 1024 * 1024,
      txBytes: 20 * 1024 * 1024,
      totalBytes: 80 * 1024 * 1024,
      percentOfTotal: 12.5,
      iconDataUrl: null,
    },
    {
      uid: 104,
      appName: 'Chrome',
      packageName: 'com.android.chrome',
      rxBytes: 35 * 1024 * 1024,
      txBytes: 5 * 1024 * 1024,
      totalBytes: 40 * 1024 * 1024,
      percentOfTotal: 6.25,
      iconDataUrl: null,
    },
    {
      uid: 105,
      appName: 'Telegram',
      packageName: 'org.telegram.messenger',
      rxBytes: 20 * 1024 * 1024,
      txBytes: 5 * 1024 * 1024,
      totalBytes: 25 * 1024 * 1024,
      percentOfTotal: 3.9,
      iconDataUrl: null,
    },
    {
      uid: 106,
      appName: 'Instagram',
      packageName: 'com.instagram.android',
      rxBytes: 10 * 1024 * 1024,
      txBytes: 5 * 1024 * 1024,
      totalBytes: 15 * 1024 * 1024,
      percentOfTotal: 2.35,
      iconDataUrl: null,
    },
  ];

  const model = buildConsumingAppsChartModel(sampleApps, { maxVisibleApps: 4 });
  assert.equal(model.appCount, 6);
  assert.equal(model.slices.length, 5); // top 4 + other bucket (2 apps)
  assert.equal(model.slices[0].appName, 'YouTube');
  assert.equal(model.slices[0].barPercent, 100);
  assert.equal(model.slices[0].sharePercent, 50);
  assert.equal(model.slices[4].isOtherBucket, true);
  assert.equal(model.slices[4].appName, 'تطبيقات أخرى (2)');
  assert.equal(model.slices[4].totalBytes, 40 * 1024 * 1024);

  const empty = buildConsumingAppsChartModel([]);
  assert.equal(empty.appCount, 0);
  assert.equal(empty.slices.length, 0);
});
