import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildUnifiedPointsTimeline,
  computeDailyStreakSummary,
  evaluateDailyMissions,
  getAdenDateKey,
  shiftDateKey,
} from './dailyStreakLogic';
import {
  AP_CROWDED_THRESHOLD,
  classifyApLoadTier,
  filterDeviceLocationsByStatus,
} from './deviceLocationsMapLogic';
import { computeAdminPriorityAlerts } from './predictiveIntelligenceLogic';
import { filterAdminHubCustomers } from './adminHubLogic';
import type { AdminCustomerRecord } from '../types/nitroFeatures';
import type { AggregatedWifiDeviceLocation } from '../services/deviceLocationsService';

test('dailyStreakLogic computes Asia/Aden dates, consecutive streaks, resets, missions, and unified timeline', () => {
  // 2026-12-28T21:30:00Z is 2026-12-29 00:30 in Asia/Aden (UTC+3)
  assert.equal(getAdenDateKey(Date.UTC(2026, 11, 28, 21, 30, 0)), '2026-12-29');
  assert.equal(shiftDateKey('2026-12-29', -1), '2026-12-28');

  const summary = computeDailyStreakSummary(
    ['2026-12-25', '2026-12-27', '2026-12-28', '2026-12-29'],
    '2026-12-29'
  );
  assert.equal(summary.checkedInToday, true);
  assert.equal(summary.currentStreak, 3);
  assert.equal(summary.longestStreak, 3);
  assert.equal(summary.last7Days.length, 7);

  // Gap of 2 days resets current streak to 0
  const broken = computeDailyStreakSummary(['2026-12-25', '2026-12-26'], '2026-12-29');
  assert.equal(broken.checkedInToday, false);
  assert.equal(broken.currentStreak, 0);
  assert.equal(broken.longestStreak, 2);

  const missions = evaluateDailyMissions({
    checkedInToday: true,
    todayPredictionsCount: 1,
    hasAvailableNitroPoints: false,
  });
  assert.equal(missions.completedCount, 2);
  assert.equal(missions.totalCount, 3);

  const timelineAll = buildUnifiedPointsTimeline({
    ledgerEntries: [
      { id: '1', eventTitle: 'برشلونة × ريال مدريد', pointsDelta: 3, createdAt: '2026-12-29T10:00:00Z' },
      { id: '2', eventTitle: 'استبدال كرت', pointsDelta: -10, scoringType: 'prizeRedemption', createdAt: '2026-12-28T08:00:00Z' },
    ],
    checkInDateKeys: ['2026-12-29'],
    filter: 'all',
  });
  assert.equal(timelineAll.length, 3);
  assert.equal(timelineAll[0].source, 'checkin');

  const onlyCheckins = buildUnifiedPointsTimeline({
    ledgerEntries: [{ id: '1', pointsDelta: 3, createdAt: '2026-12-29T10:00:00Z' }],
    checkInDateKeys: ['2026-12-28', '2026-12-29'],
    filter: 'checkins',
  });
  assert.equal(onlyCheckins.length, 2);
  assert.equal(onlyCheckins.every((item) => item.source === 'checkin'), true);
});

test('Phase 3A: AP load classification, crowded AP filter, priority alerts, and smart customer segments work accurately', () => {
  assert.equal(classifyApLoadTier(2).tier, 'idle');
  assert.equal(classifyApLoadTier(6).tier, 'active');
  assert.equal(classifyApLoadTier(AP_CROWDED_THRESHOLD).tier, 'crowded');

  const sampleDevices = [
    { deviceId: 'ap1', isMapped: true, clientCount: 2 },
    { deviceId: 'ap2', isMapped: true, clientCount: 15 },
    { deviceId: 'ap3', isMapped: false, clientCount: 12 },
  ] as unknown as AggregatedWifiDeviceLocation[];

  assert.equal(filterDeviceLocationsByStatus(sampleDevices, 'crowded').length, 2);

  const alerts = computeAdminPriorityAlerts({
    metrics: {
      unreadNotificationsCount: 0,
      totalNotificationsCount: 0,
      customersCount: 10,
      wifiDevicesCount: 3,
      mappedWifiDevicesCount: 2,
      topConsumersCount: 3,
      weeklyArchivesCount: 1,
      winnersCount: 0,
      activeTiersCount: 1,
      availablePrizesCount: 10,
      unreadThreadsCount: 0,
      totalAdsCount: 1,
      dropdownItemsCount: 3,
      speedOptionsCount: 3,
      pendingSyncCount: 0,
    },
    prizes: [],
    wifiDevicesSummary: {
      totalDevices: 5,
      mappedDevices: 3,
      crowdedDevicesCount: 1,
    },
  });
  assert.ok(alerts.some((a) => a.id === 'wifi-aps-unmapped'));
  assert.ok(alerts.some((a) => a.id === 'wifi-aps-crowded'));

  const nowMs = Date.UTC(2026, 11, 29);
  const customers: AdminCustomerRecord[] = [
    {
      uid: 'c1',
      fullName: 'نشط عالي',
      email: 'a@b.com',
      phone: '770000001',
      role: 'user',
      isDeleted: false,
      remainingAttempts: 2,
      totalAttempts: 3,
      activeVoucher: '1111',
      bytesUsedTotal: 250 * 1024 * 1024,
      remainBytesTotal: 100 * 1024 * 1024,
      sessionTimeLeft: '2h',
      dailyRecords: [],
      createdAtMillis: nowMs - 2 * 86_400_000,
      lastConnectedAtMillis: nowMs - 3600_000,
      syncStatus: 'SYNCED',
    },
    {
      uid: 'c2',
      fullName: 'خامل قديم',
      email: 'b@b.com',
      phone: '770000002',
      role: 'user',
      isDeleted: false,
      remainingAttempts: 0,
      totalAttempts: 1,
      activeVoucher: '—',
      bytesUsedTotal: 20 * 1024 * 1024,
      remainBytesTotal: 0,
      sessionTimeLeft: '',
      dailyRecords: [],
      createdAtMillis: nowMs - 20 * 86_400_000,
      lastConnectedAtMillis: nowMs - 14 * 86_400_000,
      syncStatus: 'SYNCED',
    },
  ];
  const inactive = filterAdminHubCustomers({
    customers,
    searchQuery: '',
    filter: 'INACTIVE_7D',
    nowMs,
  });
  assert.equal(inactive.length, 1);
  assert.equal(inactive[0].uid, 'c2');

  const top = filterAdminHubCustomers({
    customers,
    searchQuery: '',
    filter: 'TOP_CONSUMERS',
    nowMs,
  });
  assert.equal(top.length, 1);
  assert.equal(top[0].uid, 'c1');
});

test('Phase 4: Native Android balance widget & live notification backup switch contracts are properly wired', async () => {
  const { readFileSync } = await import('node:fs');
  const { resolve } = await import('node:path');
  const root = process.cwd();

  const manifest = readFileSync(resolve(root, 'app/src/main/AndroidManifest.xml'), 'utf8');
  const widgetKt = readFileSync(
    resolve(root, 'app/src/main/java/com/nitro/hotspot/widget/NitroBalanceWidgetProvider.kt'),
    'utf8'
  );
  const widgetLayout = readFileSync(
    resolve(root, 'app/src/main/res/layout/widget_nitro_balance.xml'),
    'utf8'
  );
  const notifHelper = readFileSync(
    resolve(root, 'app/src/main/java/com/nitro/hotspot/alerts/NitroNotificationHelper.kt'),
    'utf8'
  );
  const livePrefs = readFileSync(
    resolve(root, 'app/src/main/java/com/nitro/hotspot/alerts/NitroLiveNotificationPrefs.kt'),
    'utf8'
  );

  const notifMath = readFileSync(
    resolve(root, 'app/src/main/java/com/nitro/hotspot/alerts/NitroLiveNotificationMath.kt'),
    'utf8'
  );

  assert.ok(manifest.includes('.widget.NitroBalanceWidgetProvider'));
  assert.ok(manifest.includes('android.appwidget.action.APPWIDGET_UPDATE'));
  assert.ok(widgetKt.includes('NitroLiveNotificationPrefs.loadPersistedSessionSnapshot'));
  assert.ok(widgetKt.includes('NitroLiveNotificationMath.formatRemainBytesLabel'));
  assert.ok(widgetKt.includes('NitroLiveNotificationMath.formatSessionTimeLeftLabel'));
  assert.ok(widgetKt.includes('NitroLiveNotificationMath.maskVoucherForNotification'));
  assert.ok(notifMath.includes('fun formatRemainBytesLabel('));
  assert.ok(notifMath.includes('fun formatSessionTimeLeftLabel('));
  assert.ok(notifMath.includes('fun maskVoucherForNotification('));
  assert.ok(widgetKt.includes('ALERT_TYPE_BACKUP_SWITCH'));
  assert.ok(widgetLayout.includes('nitro_widget_balance'));
  assert.ok(widgetLayout.includes('nitro_widget_switch_btn'));
  assert.ok(notifHelper.includes('تبديل للكرت الاحتياطي'));
  assert.ok(notifHelper.includes('backup_switch'));
  assert.ok(livePrefs.includes('NitroBalanceWidgetProvider.requestRefreshAll'));
});

