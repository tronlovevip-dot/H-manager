import test from 'node:test';
import assert from 'node:assert/strict';
import {
  filterWifiUsageApps,
  formatWifiUsageBytes,
  fromAppUsagePeriod,
  normalizeWifiUsageStats,
  resolveWifiUsageTimeRange,
  sanitizeAppIconDataUrl,
  toAppUsagePeriod,
} from './wifiUsageLogic';

test('resolveWifiUsageTimeRange computes exact windows for session, today, 7d, and 30d', () => {
  const now = new Date('2026-06-15T14:30:00.000Z').getTime();
  const sessionStart = now - 25 * 60 * 1000;

  const sessionRange = resolveWifiUsageTimeRange('session', now, sessionStart);
  assert.equal(sessionRange.startTime, sessionStart);
  assert.equal(sessionRange.endTime, now);

  // Fallback when sessionStart is missing or in the future
  const sessionFallback = resolveWifiUsageTimeRange('session', now, now + 5000);
  assert.equal(sessionFallback.startTime, now - 3600_000);

  const todayRange = resolveWifiUsageTimeRange('today', now);
  const expectedMidnight = new Date(now);
  expectedMidnight.setHours(0, 0, 0, 0);
  assert.equal(todayRange.startTime, expectedMidnight.getTime());
  assert.equal(todayRange.endTime, now);

  const weekRange = resolveWifiUsageTimeRange('7d', now);
  assert.equal(weekRange.endTime - weekRange.startTime, 7 * 24 * 3600_000);

  const monthRange = resolveWifiUsageTimeRange('30d', now);
  assert.equal(monthRange.endTime - monthRange.startTime, 30 * 24 * 3600_000);
});

test('normalizeWifiUsageStats drops zero-byte apps, merges duplicates, sorts descending, and computes accurate shares', () => {
  const summary = normalizeWifiUsageStats([
    {
      uid: 10120,
      appName: 'App B',
      packageName: 'com.example.b',
      rxBytes: 150_000_000,
      txBytes: 50_000_000,
      iconBase64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    },
    {
      uid: 10105,
      appName: 'App A',
      packageName: 'com.example.a',
      rxBytes: 700_000_000,
      txBytes: 100_000_000,
    },
    {
      uid: 10199,
      appName: 'Zero App',
      packageName: 'com.example.zero',
      rxBytes: 0,
      txBytes: 0,
    },
    {
      uid: 10120,
      appName: 'App B',
      packageName: 'com.example.b',
      rxBytes: 100_000_000,
      txBytes: 0,
    },
  ]);

  assert.equal(summary.apps.length, 2);
  assert.equal(summary.apps[0].packageName, 'com.example.a');
  assert.equal(summary.apps[0].totalBytes, 800_000_000);
  assert.equal(summary.apps[1].packageName, 'com.example.b');
  assert.equal(summary.apps[1].totalBytes, 300_000_000);
  assert.equal(summary.totalRxBytes, 950_000_000);
  assert.equal(summary.totalTxBytes, 150_000_000);
  assert.equal(summary.totalBytes, 1_100_000_000);
  assert.equal(summary.apps[0].percentOfTotal, 72.7);
  assert.equal(summary.apps[1].percentOfTotal, 27.3);
  assert.ok(summary.apps[1].iconDataUrl?.startsWith('data:image/png;base64,'));
});

test('sanitizeAppIconDataUrl blocks unsafe strings and accepts valid Base64 PNG strings', () => {
  assert.equal(sanitizeAppIconDataUrl(null), null);
  assert.equal(sanitizeAppIconDataUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeAppIconDataUrl('<svg onload=alert(1)>'), null);
  const valid = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  assert.equal(sanitizeAppIconDataUrl(valid), `data:image/png;base64,${valid}`);
});

test('formatWifiUsageBytes, filterWifiUsageApps, and period mappers behave accurately', () => {
  assert.equal(formatWifiUsageBytes(0), '0 B');
  assert.equal(formatWifiUsageBytes(2048), '2 KB');
  assert.equal(formatWifiUsageBytes(15 * 1024 * 1024), '15.00 MB');
  assert.equal(formatWifiUsageBytes(2.5 * 1024 * 1024 * 1024), '2.50 GB');

  assert.equal(fromAppUsagePeriod('current-session'), 'session');
  assert.equal(fromAppUsagePeriod('today'), 'today');
  assert.equal(fromAppUsagePeriod('week'), '7d');
  assert.equal(fromAppUsagePeriod('month'), '30d');
  assert.equal(toAppUsagePeriod('session'), 'current-session');
  assert.equal(toAppUsagePeriod('7d'), 'week');

  const apps = normalizeWifiUsageStats([
    { uid: 1, appName: 'المتصفح', packageName: 'org.example.browser', rxBytes: 5000, txBytes: 1000 },
    { uid: 2, appName: 'الفيديو', packageName: 'org.example.video', rxBytes: 9000, txBytes: 1000 },
  ]).apps;

  assert.equal(filterWifiUsageApps(apps, 'browser').length, 1);
  assert.equal(filterWifiUsageApps(apps, 'الفيديو').length, 1);
  assert.equal(filterWifiUsageApps(apps, '').length, 2);
});
