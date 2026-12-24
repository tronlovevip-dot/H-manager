import test from 'node:test';
import assert from 'node:assert/strict';
import {
  WIFI_USAGE_CACHE_TTL_MS,
  checkWifiUsagePermission,
  clearWifiUsageStatsCache,
  fetchRealWifiUsageStats,
  requestWifiUsagePermission,
  type WifiUsageRuntimeAdapter,
} from './wifiUsageService';
import { WIFI_USAGE_WEB_ONLY_MESSAGE_AR } from '../utils/wifiUsageLogic';

test('Web / Preview mode never calls native plugin and returns zero mock data with official notice', async () => {
  let nativeCalled = false;
  const webAdapter: WifiUsageRuntimeAdapter = {
    isNativePlatform: () => false,
    now: () => 1_780_000_000_000,
    plugin: {
      checkPermission: async () => {
        nativeCalled = true;
        return { granted: true };
      },
      requestPermission: async () => {
        nativeCalled = true;
        return { opened: true };
      },
      getWifiUsageStats: async () => {
        nativeCalled = true;
        return { granted: true, apps: [] };
      },
    },
  };

  const perm = await checkWifiUsagePermission(webAdapter);
  assert.equal(perm.isNativePlatform, false);
  assert.equal(perm.hasPermission, false);

  const req = await requestWifiUsagePermission(webAdapter);
  assert.equal(req.opened, false);
  assert.equal(req.isNativePlatform, false);

  const stats = await fetchRealWifiUsageStats({ filter: 'today' }, webAdapter);
  assert.equal(stats.isNativePlatform, false);
  assert.equal(stats.hasPermission, false);
  assert.equal(stats.apps.length, 0);
  assert.equal(stats.totalBytes, 0);
  assert.equal(stats.webOnlyNoticeAr, WIFI_USAGE_WEB_ONLY_MESSAGE_AR);
  assert.equal(nativeCalled, false);
});

test('Native Android without Usage Access returns hasPermission=false without querying stats', async () => {
  let statsQueried = false;
  let settingsOpened = false;

  const nativeNoPermAdapter: WifiUsageRuntimeAdapter = {
    isNativePlatform: () => true,
    now: () => 1_780_000_000_000,
    plugin: {
      checkPermission: async () => ({ granted: false }),
      requestPermission: async () => {
        settingsOpened = true;
        return { opened: true };
      },
      getWifiUsageStats: async () => {
        statsQueried = true;
        return { granted: true, apps: [] };
      },
    },
  };

  const stats = await fetchRealWifiUsageStats({ filter: '7d' }, nativeNoPermAdapter);
  assert.equal(stats.isNativePlatform, true);
  assert.equal(stats.hasPermission, false);
  assert.equal(stats.apps.length, 0);
  assert.equal(statsQueried, false);

  const req = await requestWifiUsagePermission(nativeNoPermAdapter);
  assert.equal(req.opened, true);
  assert.equal(settingsOpened, true);
});

test('Native Android with permission passes exact startTime/endTime and returns sorted real Wi-Fi stats', async () => {
  const now = 1_780_000_000_000;
  const sessionStart = now - 45 * 60 * 1000;
  let receivedStart = 0;
  let receivedEnd = 0;

  const nativeGrantedAdapter: WifiUsageRuntimeAdapter = {
    isNativePlatform: () => true,
    now: () => now,
    plugin: {
      checkPermission: async () => ({ granted: true }),
      requestPermission: async () => ({ opened: true }),
      getWifiUsageStats: async ({ startTime, endTime }) => {
        receivedStart = startTime;
        receivedEnd = endTime;
        return {
          granted: true,
          startTime,
          endTime,
          fetchedAtMillis: now,
          apps: [
            {
              uid: 10200,
              appName: 'Browser',
              packageName: 'org.example.browser',
              rxBytes: 20_000_000,
              txBytes: 5_000_000,
              iconBase64: null,
            },
            {
              uid: 10201,
              appName: 'Video Player',
              packageName: 'org.example.video',
              rxBytes: 70_000_000,
              txBytes: 5_000_000,
              iconBase64: null,
            },
          ],
        };
      },
    },
  };

  const stats = await fetchRealWifiUsageStats(
    { filter: 'session', sessionStartMillis: sessionStart },
    nativeGrantedAdapter
  );

  assert.equal(receivedStart, sessionStart);
  assert.equal(receivedEnd, now);
  assert.equal(stats.isNativePlatform, true);
  assert.equal(stats.hasPermission, true);
  assert.equal(stats.apps.length, 2);
  assert.equal(stats.apps[0].packageName, 'org.example.video');
  assert.equal(stats.apps[0].percentOfTotal, 75);
  assert.equal(stats.apps[1].packageName, 'org.example.browser');
  assert.equal(stats.apps[1].percentOfTotal, 25);
  assert.equal(stats.totalRxBytes, 90_000_000);
  assert.equal(stats.totalTxBytes, 10_000_000);
  assert.equal(stats.totalBytes, 100_000_000);
});

test('Concurrent fetchRealWifiUsageStats calls deduplicate in-flight scan and reuse 12s TTL cache', async () => {
  let currentNow = 1_780_000_000_000;
  let pluginCalls = 0;

  const adapter: WifiUsageRuntimeAdapter = {
    isNativePlatform: () => true,
    now: () => currentNow,
    plugin: {
      checkPermission: async () => ({ granted: true }),
      requestPermission: async () => ({ opened: true }),
      getWifiUsageStats: async ({ startTime, endTime }) => {
        pluginCalls += 1;
        await new Promise((resolve) => setTimeout(resolve, 15));
        return {
          granted: true,
          startTime,
          endTime,
          fetchedAtMillis: currentNow,
          apps: [
            {
              uid: 10500,
              appName: 'YouTube',
              packageName: 'com.google.android.youtube',
              rxBytes: 50_000_000,
              txBytes: 2_000_000,
              iconBase64: 'ZmFrZQ==',
            },
          ],
        };
      },
    },
  };

  // 4 simultaneous calls (including background no-icons sync) should trigger only 1 scan
  const [r1, r2, r3, r4] = await Promise.all([
    fetchRealWifiUsageStats({ filter: 'today' }, adapter),
    fetchRealWifiUsageStats({ filter: 'today' }, adapter),
    fetchRealWifiUsageStats({ filter: 'today', includeIcons: false }, adapter),
    fetchRealWifiUsageStats({ filter: 'today' }, adapter),
  ]);

  assert.equal(pluginCalls, 1);
  assert.equal(r1.totalBytes, 52_000_000);
  assert.equal(r2.totalBytes, 52_000_000);
  assert.equal(r3.totalBytes, 52_000_000);
  assert.equal(r4.totalBytes, 52_000_000);

  // Within TTL (12s), subsequent UI & no-icons calls hit cache with zero native calls
  currentNow += WIFI_USAGE_CACHE_TTL_MS - 1_000;
  await fetchRealWifiUsageStats({ filter: 'today' }, adapter);
  await fetchRealWifiUsageStats({ filter: 'today', includeIcons: false }, adapter);
  assert.equal(pluginCalls, 1);

  // After TTL expires, next call re-scans native plugin
  currentNow += 2_000;
  await fetchRealWifiUsageStats({ filter: 'today' }, adapter);
  assert.equal(pluginCalls, 2);

  // Explicit cache clear triggers fresh query immediately
  clearWifiUsageStatsCache(adapter);
  await fetchRealWifiUsageStats({ filter: 'today' }, adapter);
  assert.equal(pluginCalls, 3);
});

test('WebView AndroidBridge checkPermission uses lightweight getPermissionsStatusJson and no-icons routes to getAppIntelligenceJsonNoIcons', async () => {
  const originalWindow = (globalThis as { window?: unknown }).window;
  let permissionsCalls = 0;
  let heavyIntelligenceCalls = 0;
  let noIconsIntelligenceCalls = 0;

  try {
    (globalThis as { window?: unknown }).window = {
      AndroidBridge: {
        getPermissionsStatusJson: () => {
          permissionsCalls += 1;
          return JSON.stringify({
            supported: true,
            usageAccessGranted: true,
          });
        },
        getAppIntelligenceJson: () => {
          heavyIntelligenceCalls += 1;
          return JSON.stringify({
            permissionGranted: true,
            apps: [],
          });
        },
        getAppIntelligenceJsonNoIcons: () => {
          noIconsIntelligenceCalls += 1;
          return JSON.stringify({
            permissionGranted: true,
            lastUpdatedMillis: 1_780_000_000_000,
            apps: [
              {
                uid: 10999,
                appName: 'Messenger',
                packageName: 'com.facebook.orca',
                wifiRxBytes: 12_000_000,
                wifiTxBytes: 1_000_000,
                iconBase64: null,
              },
            ],
          });
        },
      },
    };

    clearWifiUsageStatsCache();

    const perm = await checkWifiUsagePermission();
    assert.equal(perm.isNativePlatform, true);
    assert.equal(perm.hasPermission, true);
    assert.equal(permissionsCalls, 1);
    assert.equal(heavyIntelligenceCalls, 0);

    const noIconStats = await fetchRealWifiUsageStats({
      filter: '7d',
      includeIcons: false,
      forceRefresh: true,
    });
    assert.equal(noIconStats.hasPermission, true);
    assert.equal(noIconStats.totalBytes, 13_000_000);
    assert.equal(noIconsIntelligenceCalls, 1);
    assert.equal(heavyIntelligenceCalls, 0);
  } finally {
    clearWifiUsageStatsCache();
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
  }
});
