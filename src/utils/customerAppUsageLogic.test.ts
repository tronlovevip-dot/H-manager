import test from 'node:test';
import assert from 'node:assert/strict';
import type { AdminLocalCustomerAppUsageRecord } from '../types/nitroFeatures';
import {
  CUSTOMER_APP_USAGE_AUTO_UPLOAD_COOLDOWN_MS,
  CUSTOMER_APP_USAGE_MAX_APPS,
  aggregateGeneralAppConsumption,
  buildCustomerAppUsageSnapshotPayload,
  buildCustomerAppUsageSummaryText,
  executeFetchCommitThenDeleteFlow,
  normalizeCustomerAppUsagePeriod,
  shouldUploadCustomerAppUsageSnapshot,
} from './customerAppUsageLogic';

test('normalizeCustomerAppUsagePeriod caps to top 15 Wi-Fi apps, deduplicates packages, and sorts descending', () => {
  const raw = Array.from({ length: 22 }, (_, i) => ({
    appName: `App ${i + 1}`,
    packageName: `com.example.app${i + 1}`,
    rxBytes: (i + 1) * 10 * 1024 * 1024,
    txBytes: (i + 1) * 1024 * 1024,
  }));
  // Add duplicate package + zero-byte noise
  raw.push({
    appName: 'App 22',
    packageName: 'com.example.app22',
    rxBytes: 5 * 1024 * 1024,
    txBytes: 1024 * 1024,
  });
  raw.push({
    appName: 'Idle App',
    packageName: 'com.example.idle',
    rxBytes: 0,
    txBytes: 0,
  });

  const normalized = normalizeCustomerAppUsagePeriod(raw);
  assert.equal(normalized.apps.length, CUSTOMER_APP_USAGE_MAX_APPS);
  assert.equal(normalized.apps[0].packageName, 'com.example.app22');
  assert.ok(normalized.apps[0].totalBytes > normalized.apps[1].totalBytes);
  assert.ok(normalized.totalBytes > 0);
  assert.ok(normalized.apps[0].sharePercent > 0 && normalized.apps[0].sharePercent <= 100);
});

test('shouldUploadCustomerAppUsageSnapshot respects 6h cooldown unless Admin pull request exists', () => {
  const now = 1_750_000_000_000;

  assert.equal(
    shouldUploadCustomerAppUsageSnapshot({
      lastUploadedAtMillis: null,
      nowMillis: now,
      hasPendingAdminPullRequest: false,
    }).shouldUpload,
    true
  );

  // Within cooldown without pull request -> skip
  const recentCheck = shouldUploadCustomerAppUsageSnapshot({
    lastUploadedAtMillis: now - 30 * 60 * 1000,
    nowMillis: now,
    hasPendingAdminPullRequest: false,
  });
  assert.equal(recentCheck.shouldUpload, false);
  assert.equal(recentCheck.reason, 'COOLDOWN_ACTIVE');

  // Within cooldown WITH Admin pull request -> upload immediately
  const pullOverride = shouldUploadCustomerAppUsageSnapshot({
    lastUploadedAtMillis: now - 30 * 60 * 1000,
    nowMillis: now,
    hasPendingAdminPullRequest: true,
    pullRequestTimestampMillis: now - 60_000,
  });
  assert.equal(pullOverride.shouldUpload, true);
  assert.equal(pullOverride.reason, 'ADMIN_PULL_REQUEST');

  // After cooldown -> upload automatically
  const elapsed = shouldUploadCustomerAppUsageSnapshot({
    lastUploadedAtMillis: now - CUSTOMER_APP_USAGE_AUTO_UPLOAD_COOLDOWN_MS - 1000,
    nowMillis: now,
    hasPendingAdminPullRequest: false,
  });
  assert.equal(elapsed.shouldUpload, true);
  assert.equal(elapsed.reason, 'COOLDOWN_ELAPSED');
});

test('executeFetchCommitThenDeleteFlow commits locally BEFORE deleting cloud docs and handles cloud delete retry safely', async () => {
  const events: string[] = [];
  let localStore: AdminLocalCustomerAppUsageRecord | null = null;
  const payload = buildCustomerAppUsageSnapshotPayload({
    uid: 'cust_101',
    capturedAtMillis: 1_750_000_000_000,
    todayRawApps: [
      { appName: 'YouTube', packageName: 'com.google.android.youtube', rxBytes: 420_000_000, txBytes: 12_000_000 },
    ],
    weekRawApps: [
      { appName: 'YouTube', packageName: 'com.google.android.youtube', rxBytes: 1_500_000_000, txBytes: 50_000_000 },
      { appName: 'TikTok', packageName: 'com.zhiliaoapp.musically', rxBytes: 900_000_000, txBytes: 20_000_000 },
    ],
  });

  const res = await executeFetchCommitThenDeleteFlow({
    uid: 'cust_101',
    customerName: 'أحمد علي',
    customerPhone: '771234567',
    nowMillis: 1_750_000_123_000,
    fetchCloudSnapshot: async () => {
      events.push('fetch');
      return payload;
    },
    saveLocalRecord: async (rec) => {
      events.push(rec.pendingCloudDelete ? 'save_pending' : 'save_final');
      localStore = rec;
    },
    verifyLocalRecord: async () => {
      events.push('verify');
      return localStore;
    },
    deleteCloudDocuments: async () => {
      events.push('delete_cloud');
    },
  });

  assert.equal(res.status, 'FETCHED_AND_PURGED');
  assert.deepEqual(events, ['fetch', 'save_pending', 'verify', 'delete_cloud', 'save_final']);
  if (res.status === 'FETCHED_AND_PURGED') {
    assert.equal(res.record.pendingCloudDelete, false);
    assert.equal(res.record.cloudDeletedAtMillis, 1_750_000_123_000);
  }

  // Verify cloud delete is NEVER called if local verification fails
  let cloudDeleteCalled = false;
  await assert.rejects(
    () =>
      executeFetchCommitThenDeleteFlow({
        uid: 'cust_101',
        customerName: 'أحمد علي',
        customerPhone: '771234567',
        fetchCloudSnapshot: async () => payload,
        saveLocalRecord: async () => undefined,
        verifyLocalRecord: async () => null,
        deleteCloudDocuments: async () => {
          cloudDeleteCalled = true;
        },
      }),
    /لم يتم حذف النسخة السحابية/
  );
  assert.equal(cloudDeleteCalled, false);

  // Verify cloud delete failure keeps local record intact with pendingCloudDelete=true
  let retryStore: AdminLocalCustomerAppUsageRecord | null = null;
  const partialRes = await executeFetchCommitThenDeleteFlow({
    uid: 'cust_101',
    customerName: 'أحمد علي',
    customerPhone: '771234567',
    nowMillis: 1_750_000_555_000,
    fetchCloudSnapshot: async () => payload,
    saveLocalRecord: async (rec) => {
      retryStore = rec;
    },
    verifyLocalRecord: async () => retryStore,
    deleteCloudDocuments: async () => {
      throw new Error('Network offline');
    },
  });
  assert.equal(partialRes.status, 'FETCHED_LOCAL_DELETE_PENDING');
  if (partialRes.status === 'FETCHED_LOCAL_DELETE_PENDING') {
    assert.equal(partialRes.record.pendingCloudDelete, true);
    assert.equal(partialRes.record.cloudDeletedAtMillis, null);
    assert.equal(partialRes.record.today.apps[0].appName, 'YouTube');
  }
});

test('buildCustomerAppUsageSummaryText builds clear Arabic copy for manual sharing', () => {
  const payload = buildCustomerAppUsageSnapshotPayload({
    uid: 'cust_202',
    capturedAtMillis: 1_750_000_000_000,
    todayRawApps: [
      { appName: 'TikTok', packageName: 'com.zhiliaoapp.musically', rxBytes: 600 * 1024 * 1024, txBytes: 15 * 1024 * 1024 },
      { appName: 'YouTube', packageName: 'com.google.android.youtube', rxBytes: 300 * 1024 * 1024, txBytes: 10 * 1024 * 1024 },
    ],
    weekRawApps: [],
  });
  const record: AdminLocalCustomerAppUsageRecord = {
    uid: 'cust_202',
    customerName: 'سالم محمد',
    customerPhone: '771112233',
    capturedAtMillis: payload.capturedAtMillis,
    fetchedAtMillis: payload.capturedAtMillis + 5000,
    cloudDeletedAtMillis: payload.capturedAtMillis + 5000,
    pendingCloudDelete: false,
    today: payload.today,
    last7Days: payload.last7Days,
  };

  const todaySummary = buildCustomerAppUsageSummaryText({
    customerName: 'سالم محمد',
    period: 'today',
    record,
  });
  assert.match(todaySummary, /سالم محمد/);
  assert.match(todaySummary, /اليوم/);
  assert.match(todaySummary, /1\. TikTok:/);
  assert.match(todaySummary, /2\. YouTube:/);
  assert.match(todaySummary, /تطبيق NITRO/);

  const emptyWeekSummary = buildCustomerAppUsageSummaryText({
    customerName: 'سالم محمد',
    period: 'last7Days',
    record,
  });
  assert.match(emptyWeekSummary, /آخر 7 أيام/);
  assert.match(emptyWeekSummary, /لم يُسجَّل استهلاك بارز/);
});

test('aggregateGeneralAppConsumption merges across customers, tracks top consumer, excludes UIDs, handles periods, and caps at 10', () => {
  const makeRec = (
    uid: string,
    customerName: string,
    todayApps: Array<{ appName: string; packageName: string; rxBytes: number; txBytes: number }>,
    weekApps: Array<{ appName: string; packageName: string; rxBytes: number; txBytes: number }>,
    fetchedAtMillis = 1_750_000_000_000
  ): AdminLocalCustomerAppUsageRecord => {
    const payload = buildCustomerAppUsageSnapshotPayload({
      uid,
      capturedAtMillis: fetchedAtMillis,
      todayRawApps: todayApps,
      weekRawApps: weekApps,
    });
    return {
      uid,
      customerName,
      customerPhone: '771000000',
      capturedAtMillis: fetchedAtMillis,
      fetchedAtMillis,
      cloudDeletedAtMillis: fetchedAtMillis,
      pendingCloudDelete: false,
      today: payload.today,
      last7Days: payload.last7Days,
    };
  };

  const extraApps = Array.from({ length: 12 }, (_, i) => ({
    appName: `Extra ${i + 1}`,
    packageName: `com.extra.app${i + 1}`,
    rxBytes: (i + 1) * 10 * 1024 * 1024,
    txBytes: 1024 * 1024,
  }));

  const records: AdminLocalCustomerAppUsageRecord[] = [
    makeRec(
      'u1',
      'علي',
      [
        { appName: 'YouTube', packageName: 'com.google.android.youtube', rxBytes: 200_000_000, txBytes: 10_000_000 },
      ],
      [
        { appName: 'YouTube', packageName: 'com.google.android.youtube', rxBytes: 500_000_000, txBytes: 20_000_000 },
        { appName: 'YouTube', packageName: 'com.google.android.youtube', rxBytes: 100_000_000, txBytes: 0 },
        ...extraApps,
      ]
    ),
    makeRec(
      'u2',
      'سالم',
      [
        { appName: 'TikTok', packageName: 'com.zhiliaoapp.musically', rxBytes: 300_000_000, txBytes: 5_000_000 },
      ],
      [
        { appName: 'YouTube', packageName: 'com.google.android.youtube', rxBytes: 900_000_000, txBytes: 30_000_000 },
        { appName: 'TikTok', packageName: 'com.zhiliaoapp.musically', rxBytes: 700_000_000, txBytes: 20_000_000 },
      ]
    ),
    // Excluded admin/deleted customer should be ignored
    makeRec(
      'u-excluded',
      'محذوف',
      [
        { appName: 'Huge', packageName: 'com.huge.app', rxBytes: 9_000_000_000, txBytes: 0 },
      ],
      [
        { appName: 'Huge', packageName: 'com.huge.app', rxBytes: 9_000_000_000, txBytes: 0 },
      ]
    ),
  ];

  const weekSummary = aggregateGeneralAppConsumption({
    records,
    period: 'last7Days',
    excludedUids: new Set(['u-excluded']),
    customersByUid: new Map([['u2', { fullName: 'سالم المحدث' }]]),
  });

  assert.equal(weekSummary.reportingCustomersCount, 2);
  assert.equal(weekSummary.topApps.length, 10);
  assert.equal(weekSummary.topApps[0].packageName, 'com.google.android.youtube');
  assert.equal(weekSummary.topApps[0].customersCount, 2);
  assert.equal(weekSummary.topApps[0].topCustomerName, 'سالم المحدث');
  assert.equal(weekSummary.topApps[0].topCustomerBytes, 930_000_000);
  assert.equal(weekSummary.topApps[0].totalBytes, 1_550_000_000);
  assert.ok(weekSummary.topApps[0].sharePercent > 0 && weekSummary.topApps[0].sharePercent <= 100);
  assert.equal(weekSummary.topApps[1].packageName, 'com.zhiliaoapp.musically');
  assert.equal(weekSummary.topApps[1].customersCount, 1);

  const todaySummary = aggregateGeneralAppConsumption({
    records,
    period: 'today',
    excludedUids: new Set(['u-excluded']),
  });
  assert.equal(todaySummary.reportingCustomersCount, 2);
  assert.equal(todaySummary.topApps.length, 2);
  assert.equal(todaySummary.topApps[0].packageName, 'com.zhiliaoapp.musically');
  assert.equal(todaySummary.topApps[0].totalBytes, 305_000_000);
  assert.equal(todaySummary.topApps[1].packageName, 'com.google.android.youtube');
  assert.equal(todaySummary.topApps[1].totalBytes, 210_000_000);
});

