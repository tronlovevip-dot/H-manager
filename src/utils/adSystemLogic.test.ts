import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aggregateAdAnalytics,
  buildAdDailyCapId,
  buildAdDailyStatId,
  buildAdRewardClaimId,
  clampAdDurationSeconds,
  clampMaxDailyClaims,
  clampRewardAttempts,
  computeRemainingAdSeconds,
  createForegroundWatchTracker,
  formatAdBytes,
  formatUtcYmd,
  getAdPlacementDurationSeconds,
  getEligibleAdsForPlacement,
  isDateYmdInPeriod,
  pickNextRotatedAd,
  stepForegroundWatchTracker,
} from './adSystemLogic';
import type { AdCampaign, AdDailyStatRecord } from '../types/nitroFeatures';

function makeAd(overrides: Partial<AdCampaign> = {}): AdCampaign {
  return {
    id: 'ad_1',
    title: 'إعلان تجريبي',
    adType: 'IMAGE',
    textContent: '',
    mediaUrl: 'https://firebasestorage.googleapis.com/v0/b/test/o/ad.jpg',
    storagePath: 'ads/ad_1/ad.jpg',
    mimeType: 'image/jpeg',
    fileSizeBytes: 512_000,
    isEnabled: true,
    isArchived: false,
    requirementMode: 'MANDATORY',
    rewardAttempts: 2,
    maxDailyClaimsPerUser: 1,
    showInWheel: true,
    showInOverlay: true,
    wheelDurationSeconds: 10,
    overlayDurationSeconds: 20,
    priorityOrder: 1,
    createdByUid: 'admin_1',
    createdAtMillis: 1_700_000_000_000,
    updatedAtMillis: 1_700_000_000_000,
    ...overrides,
  };
}

test('Only enabled and non-archived ads appear and sort by priority order per placement', () => {
  const ads: AdCampaign[] = [
    makeAd({ id: 'disabled', isEnabled: false, priorityOrder: 0 }),
    makeAd({ id: 'archived', isArchived: true, priorityOrder: 0 }),
    makeAd({ id: 'overlay_only', showInWheel: false, showInOverlay: true, priorityOrder: 1 }),
    makeAd({ id: 'wheel_p2', showInWheel: true, showInOverlay: false, priorityOrder: 5 }),
    makeAd({ id: 'wheel_p1', showInWheel: true, showInOverlay: true, priorityOrder: 2 }),
  ];

  const wheelAds = getEligibleAdsForPlacement(ads, 'WHEEL');
  assert.deepEqual(
    wheelAds.map((a) => a.id),
    ['wheel_p1', 'wheel_p2']
  );

  const overlayAds = getEligibleAdsForPlacement(ads, 'OVERLAY');
  assert.deepEqual(
    overlayAds.map((a) => a.id),
    ['overlay_only', 'wheel_p1']
  );

  // Rotation advances deterministically without repeating until wrapped
  const r1 = pickNextRotatedAd(overlayAds, 0);
  const r2 = pickNextRotatedAd(overlayAds, r1.nextRotationIndex);
  const r3 = pickNextRotatedAd(overlayAds, r2.nextRotationIndex);
  assert.equal(r1.ad?.id, 'overlay_only');
  assert.equal(r2.ad?.id, 'wheel_p1');
  assert.equal(r3.ad?.id, 'overlay_only');
});

test('Independent wheel vs overlay durations are preserved and clamped safely', () => {
  const ad = makeAd({ wheelDurationSeconds: 7, overlayDurationSeconds: 25 });
  assert.equal(getAdPlacementDurationSeconds(ad, 'WHEEL'), 7);
  assert.equal(getAdPlacementDurationSeconds(ad, 'OVERLAY'), 25);
  assert.equal(clampAdDurationSeconds(1), 3);
  assert.equal(clampAdDurationSeconds(999), 300);
  assert.equal(clampRewardAttempts(99), 50);
});

test('Foreground visibility tracker pauses completely when tab/screen goes to background', () => {
  let tracker = createForegroundWatchTracker(true);
  tracker = { ...tracker, lastTickAtMs: 1000 };
  // Active for 4 seconds
  tracker = stepForegroundWatchTracker(tracker, 5000, true, false);
  // Goes hidden for 15 seconds — must NOT credit background time
  tracker = stepForegroundWatchTracker(tracker, 20000, true, false); // first clamp <= 2500 if was visible
  tracker = createForegroundWatchTracker(true);
  tracker.lastTickAtMs = 1000;
  tracker = stepForegroundWatchTracker(tracker, 3000, true, false); // +2000ms
  tracker = stepForegroundWatchTracker(tracker, 4000, false, false); // switches to hidden -> adds 1000ms = 3000ms
  tracker = stepForegroundWatchTracker(tracker, 25000, false, false); // stays hidden -> adds 0ms
  tracker = stepForegroundWatchTracker(tracker, 26000, true, false); // resumes visible -> starts tick at 26000
  tracker = stepForegroundWatchTracker(tracker, 28000, true, false); // +2000ms -> total 5000ms

  const progress = computeRemainingAdSeconds(tracker.accumulatedMs, 10);
  assert.equal(progress.watchedSeconds, 5);
  assert.equal(progress.remainingSeconds, 5);
  assert.equal(progress.isTimerComplete, false);
});

test('Period filters and KPI analytics distinguish Cloud Storage size from downloaded transfer bytes and retain archived stats', () => {
  const now = Date.UTC(2026, 11, 2, 12, 0, 0);
  const today = formatUtcYmd(now);
  const fiveDaysAgo = formatUtcYmd(now - 5 * 86_400_000);
  const fortyDaysAgo = formatUtcYmd(now - 40 * 86_400_000);

  assert.equal(isDateYmdInPeriod(today, 'today', now), true);
  assert.equal(isDateYmdInPeriod(fiveDaysAgo, 'today', now), false);
  assert.equal(isDateYmdInPeriod(fiveDaysAgo, '7d', now), true);
  assert.equal(isDateYmdInPeriod(fortyDaysAgo, '30d', now), false);
  assert.equal(isDateYmdInPeriod(fortyDaysAgo, 'all', now), true);

  const ads: AdCampaign[] = [
    makeAd({
      id: 'img_1',
      title: 'صورة عرض',
      adType: 'IMAGE',
      fileSizeBytes: 1_000_000,
      isEnabled: true,
      isArchived: false,
    }),
    makeAd({
      id: 'vid_archived',
      title: 'فيديو مؤرشف',
      adType: 'VIDEO',
      fileSizeBytes: 5_000_000,
      isEnabled: false,
      isArchived: true,
    }),
  ];

  const stats: AdDailyStatRecord[] = [
    {
      statId: buildAdDailyStatId(today, 'img_1'),
      dateYmd: today,
      adId: 'img_1',
      adTitle: 'صورة عرض',
      adType: 'IMAGE',
      viewsCount: 4,
      completedViews: 3,
      skippedViews: 1,
      actualDownloadCount: 1,
      downloadedBytes: 1_000_000,
      attemptsGranted: 6,
      updatedAtMillis: now,
    },
    {
      statId: buildAdDailyStatId(fortyDaysAgo, 'vid_archived'),
      dateYmd: fortyDaysAgo,
      adId: 'vid_archived',
      adTitle: 'فيديو مؤرشف',
      adType: 'VIDEO',
      viewsCount: 10,
      completedViews: 8,
      skippedViews: 2,
      actualDownloadCount: 3,
      downloadedBytes: 15_000_000,
      attemptsGranted: 16,
      updatedAtMillis: now - 40 * 86_400_000,
    },
  ];

  const todaySummary = aggregateAdAnalytics(ads, stats, 'today', now);
  assert.equal(todaySummary.storageUsedBytes, 6_000_000);
  assert.equal(todaySummary.imageStorageBytes, 1_000_000);
  assert.equal(todaySummary.videoStorageBytes, 5_000_000);
  assert.equal(todaySummary.downloadedTransferBytes, 1_000_000);
  assert.equal(todaySummary.totalViews, 4);
  assert.equal(todaySummary.activeAdsCount, 1);
  assert.equal(todaySummary.archivedAdsCount, 1);

  const allSummary = aggregateAdAnalytics(ads, stats, 'all', now);
  assert.equal(allSummary.downloadedTransferBytes, 16_000_000);
  assert.equal(allSummary.totalViews, 14);
  assert.equal(allSummary.totalAttemptsGranted, 22);
  assert.equal(formatAdBytes(1_048_576), '1.00 MB');
  assert.equal(buildAdRewardClaimId('uid_1', 'sess_1'), 'uid_1_sess_1');
});

test('Daily per-user cap hides exhausted mandatory ads and keeps optional or remaining ads', () => {
  assert.equal(clampMaxDailyClaims(0, true), 1);
  assert.equal(clampMaxDailyClaims(99, true), 50);
  assert.equal(clampMaxDailyClaims(5, false), 0);
  assert.equal(
    buildAdDailyCapId('user_1', '2026-12-02', 'ad_promo'),
    'user_1_2026-12-02_ad_promo'
  );

  const ads: AdCampaign[] = [
    makeAd({ id: 'cap_1', requirementMode: 'MANDATORY', maxDailyClaimsPerUser: 1, priorityOrder: 1 }),
    makeAd({ id: 'cap_2', requirementMode: 'MANDATORY', maxDailyClaimsPerUser: 2, priorityOrder: 2 }),
    makeAd({ id: 'opt_1', requirementMode: 'OPTIONAL', rewardAttempts: 0, maxDailyClaimsPerUser: 0, priorityOrder: 3 }),
  ];

  const todayCounts = new Map<string, number>([
    ['cap_1', 1],
    ['cap_2', 1],
  ]);

  const wheelRemaining = getEligibleAdsForPlacement(ads, 'WHEEL', todayCounts);
  assert.deepEqual(
    wheelRemaining.map((a) => a.id),
    ['cap_2', 'opt_1']
  );

  // When second claim hits cap_2 limit (2/2), only opt_1 remains for today
  todayCounts.set('cap_2', 2);
  const wheelAfterSecond = getEligibleAdsForPlacement(ads, 'WHEEL', todayCounts);
  assert.deepEqual(
    wheelAfterSecond.map((a) => a.id),
    ['opt_1']
  );

  // Next day (empty map) brings all mandatory ads back
  const nextDay = getEligibleAdsForPlacement(ads, 'WHEEL', new Map());
  assert.deepEqual(
    nextDay.map((a) => a.id),
    ['cap_1', 'cap_2', 'opt_1']
  );
});
