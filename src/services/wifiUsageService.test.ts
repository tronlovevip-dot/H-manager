import test from 'node:test';
import assert from 'node:assert/strict';
import {
  checkWifiUsagePermission,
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
