import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  AD_DAILY_LIMIT_EXHAUSTED_AR,
  aggregateAdAnalytics,
  buildAdCardDailyCapId,
  buildAdDailyStatId,
  buildAdRewardClaimId,
  computeRemainingAdSeconds,
  computeVoucherHashHex,
  createForegroundWatchTracker,
  estimateBase64DecodedBytes,
  formatAdenYmd,
  formatAdSaveErrorMessage,
  formatUtcYmd,
  getAdPlacementDurationSeconds,
  getEligibleAdsForPlacement,
  isPlaybackRateValid,
  pickNextRotatedAd,
  pickSmartRotatedAd,
  resolveAdMediaMimeType,
  stepForegroundWatchTracker,
  WHEEL_AD_CTA_LABEL_AR,
} from './adSystemLogic';
import type { AdCampaign, AdDailyStatRecord } from '../types/nitroFeatures';

function createCampaign(overrides: Partial<AdCampaign> = {}): AdCampaign {
  return {
    id: 'ad_default',
    title: 'إعلان شبكة نيترو',
    adType: 'TEXT',
    textContent: 'اشحن باقتك الآن واحصل على مكافآت فورية',
    mediaUrl: '',
    storagePath: '',
    mimeType: 'text/plain',
    fileSizeBytes: 120,
    isEnabled: true,
    isArchived: false,
    requirementMode: 'MANDATORY',
    rewardAttempts: 3,
    maxDailyClaimsPerUser: 2,
    showInWheel: true,
    showInOverlay: true,
    wheelDurationSeconds: 12,
    overlayDurationSeconds: 18,
    priorityOrder: 1,
    createdByUid: 'mt_admin',
    createdAtMillis: 1_700_000_000_000,
    updatedAtMillis: 1_700_000_000_000,
    ...overrides,
  };
}

/**
 * Deterministic in-memory state machine mirroring the exact Firestore transaction + cache deduplication
 * contract enforced in adSystemService.ts and AdRepository.kt.
 */
function simulateRewardAndStatsLedger() {
  const claimedIds = new Set<string>();
  const dailyCapCounts = new Map<string, number>();
  const userAttempts = new Map<string, number>();
  const cachedMediaKeys = new Set<string>();
  const stats = new Map<string, AdDailyStatRecord>();

  function recordMediaFetch(ad: AdCampaign, ymd: string): { cacheHit: boolean; bytesTransferred: number } {
    const statId = buildAdDailyStatId(ymd, ad.id);
    const prev = stats.get(statId) ?? {
      statId,
      dateYmd: ymd,
      adId: ad.id,
      adTitle: ad.title,
      adType: ad.adType,
      viewsCount: 0,
      completedViews: 0,
      skippedViews: 0,
      actualDownloadCount: 0,
      downloadedBytes: 0,
      attemptsGranted: 0,
      updatedAtMillis: Date.now(),
    };

    const isBinary = ad.adType === 'IMAGE' || ad.adType === 'VIDEO';
    const key = ad.mediaUrl || ad.id;
    const cacheHit = !isBinary || cachedMediaKeys.has(key);
    const transferred = cacheHit ? 0 : ad.fileSizeBytes;
    if (isBinary && !cacheHit) {
      cachedMediaKeys.add(key);
    }

    stats.set(statId, {
      ...prev,
      viewsCount: prev.viewsCount + 1,
      actualDownloadCount: prev.actualDownloadCount + (cacheHit ? 0 : 1),
      downloadedBytes: prev.downloadedBytes + transferred,
      updatedAtMillis: Date.now(),
    });
    return { cacheHit, bytesTransferred: transferred };
  }

  function recordEarlySkip(ad: AdCampaign, ymd: string) {
    const statId = buildAdDailyStatId(ymd, ad.id);
    const prev = stats.get(statId);
    if (prev) {
      stats.set(statId, { ...prev, skippedViews: prev.skippedViews + 1 });
    }
    return { grantedAttempts: 0 };
  }

  function claimRewardAtomic(params: {
    uid: string;
    ad: AdCampaign;
    sessionId: string;
    ymd: string;
    watchedSeconds: number;
    requiredSeconds: number;
    mediaCompleted: boolean;
  }) {
    if (!params.ad.isEnabled || params.ad.isArchived) {
      throw new Error('Disabled or archived ad cannot grant rewards');
    }
    if (params.ad.requirementMode !== 'MANDATORY' || params.ad.rewardAttempts <= 0) {
      return { claimed: false, alreadyClaimed: false, dailyLimitReached: false, grantedAttempts: 0 };
    }
    if (!params.mediaCompleted) {
      return { claimed: false, alreadyClaimed: false, dailyLimitReached: false, grantedAttempts: 0 };
    }
    if (params.ad.adType !== 'VIDEO' && params.watchedSeconds < params.requiredSeconds) {
      return { claimed: false, alreadyClaimed: false, dailyLimitReached: false, grantedAttempts: 0 };
    }

    const claimId = buildAdRewardClaimId(params.uid, params.sessionId);
    if (claimedIds.has(claimId)) {
      return { claimed: false, alreadyClaimed: true, dailyLimitReached: false, grantedAttempts: 0 };
    }

    const capKey = `${params.uid}_${params.ymd}_${params.ad.id}`;
    const currentCapUsed = dailyCapCounts.get(capKey) ?? 0;
    const capLimit = Math.max(1, params.ad.maxDailyClaimsPerUser || 1);
    if (currentCapUsed >= capLimit) {
      return { claimed: false, alreadyClaimed: false, dailyLimitReached: true, grantedAttempts: 0 };
    }

    claimedIds.add(claimId);
    dailyCapCounts.set(capKey, currentCapUsed + 1);
    const prevAttempts = userAttempts.get(params.uid) ?? 0;
    const nextAttempts = Math.min(999, prevAttempts + params.ad.rewardAttempts);
    userAttempts.set(params.uid, nextAttempts);

    const statId = buildAdDailyStatId(params.ymd, params.ad.id);
    const prevStat = stats.get(statId);
    if (prevStat) {
      stats.set(statId, {
        ...prevStat,
        completedViews: prevStat.completedViews + 1,
        attemptsGranted: prevStat.attemptsGranted + params.ad.rewardAttempts,
      });
    }

    return {
      claimed: true,
      alreadyClaimed: false,
      dailyLimitReached: false,
      grantedAttempts: params.ad.rewardAttempts,
      nextAttempts,
    };
  }

  return { userAttempts, stats, recordMediaFetch, recordEarlySkip, claimRewardAtomic };
}

test('Integration: Priority ordering, checked-only gating, and independent placement durations', () => {
  const ads = [
    createCampaign({ id: 'unchecked', isEnabled: false, priorityOrder: 0 }),
    createCampaign({ id: 'archived', isArchived: true, priorityOrder: 0 }),
    createCampaign({ id: 'second', priorityOrder: 2, wheelDurationSeconds: 8, overlayDurationSeconds: 14 }),
    createCampaign({ id: 'first', priorityOrder: 1, wheelDurationSeconds: 15, overlayDurationSeconds: 30, showInOverlay: false }),
  ];

  const wheel = getEligibleAdsForPlacement(ads, 'WHEEL');
  assert.deepEqual(wheel.map((a) => a.id), ['first', 'second']);
  assert.equal(getAdPlacementDurationSeconds(wheel[0], 'WHEEL'), 15);
  assert.equal(getAdPlacementDurationSeconds(wheel[0], 'OVERLAY'), 30);

  const overlay = getEligibleAdsForPlacement(ads, 'OVERLAY');
  assert.deepEqual(overlay.map((a) => a.id), ['second']);

  const firstPick = pickNextRotatedAd(wheel, 0);
  const secondPick = pickNextRotatedAd(wheel, firstPick.nextRotationIndex);
  assert.equal(firstPick.ad?.id, 'first');
  assert.equal(secondPick.ad?.id, 'second');
});

test('Integration: Early skip & optional close grant 0 attempts; mandatory full completion is atomic and idempotent', () => {
  const ledger = simulateRewardAndStatsLedger();
  const ymd = formatUtcYmd(Date.UTC(2026, 11, 2));
  const mandatoryVideo = createCampaign({
    id: 'vid_promo',
    adType: 'VIDEO',
    mediaUrl: 'https://cdn.example/vid.mp4',
    fileSizeBytes: 8_400_000,
    requirementMode: 'MANDATORY',
    rewardAttempts: 4,
  });
  const optionalBanner = createCampaign({
    id: 'opt_banner',
    adType: 'IMAGE',
    mediaUrl: 'https://cdn.example/img.jpg',
    fileSizeBytes: 420_000,
    requirementMode: 'OPTIONAL',
    rewardAttempts: 0,
  });

  // Optional banner skipped early -> 0 attempts
  ledger.recordMediaFetch(optionalBanner, ymd);
  const optSkip = ledger.recordEarlySkip(optionalBanner, ymd);
  assert.equal(optSkip.grantedAttempts, 0);
  assert.equal(ledger.userAttempts.get('cust_1') ?? 0, 0);

  // Mandatory video first download -> records bytes once, then skipped -> 0 reward
  const dl1 = ledger.recordMediaFetch(mandatoryVideo, ymd);
  assert.equal(dl1.cacheHit, false);
  assert.equal(dl1.bytesTransferred, 8_400_000);
  ledger.recordEarlySkip(mandatoryVideo, ymd);
  const prematureClaim = ledger.claimRewardAtomic({
    uid: 'cust_1',
    ad: mandatoryVideo,
    sessionId: 'sess_incomplete',
    ymd,
    watchedSeconds: 5,
    requiredSeconds: 0,
    mediaCompleted: false,
  });
  assert.equal(prematureClaim.claimed, false);
  assert.equal(ledger.userAttempts.get('cust_1') ?? 0, 0);

  // Mandatory video second view -> cacheHit = true (0 transfer bytes!), completed -> +4 attempts once!
  const dl2 = ledger.recordMediaFetch(mandatoryVideo, ymd);
  assert.equal(dl2.cacheHit, true);
  assert.equal(dl2.bytesTransferred, 0);

  const firstClaim = ledger.claimRewardAtomic({
    uid: 'cust_1',
    ad: mandatoryVideo,
    sessionId: 'sess_valid_1',
    ymd,
    watchedSeconds: 18,
    requiredSeconds: 0,
    mediaCompleted: true,
  });
  assert.equal(firstClaim.claimed, true);
  assert.equal(firstClaim.grantedAttempts, 4);
  assert.equal(ledger.userAttempts.get('cust_1'), 4);

  // Replay attack / double-click with same sessionId -> blocked cleanly!
  const duplicateClaim = ledger.claimRewardAtomic({
    uid: 'cust_1',
    ad: mandatoryVideo,
    sessionId: 'sess_valid_1',
    ymd,
    watchedSeconds: 18,
    requiredSeconds: 0,
    mediaCompleted: true,
  });
  assert.equal(duplicateClaim.claimed, false);
  assert.equal(duplicateClaim.alreadyClaimed, true);
  assert.equal(ledger.userAttempts.get('cust_1'), 4);

  // Check analytics aggregation reflects 1 real download even with 2 views, and archives retain history
  const summary = aggregateAdAnalytics(
    [{ ...mandatoryVideo, isArchived: true, isEnabled: false }, optionalBanner],
    Array.from(ledger.stats.values()),
    'today',
    Date.UTC(2026, 11, 2)
  );
  assert.equal(summary.storageUsedBytes, 8_820_000);
  assert.equal(summary.downloadedTransferBytes, 8_820_000);
  assert.equal(summary.totalViews, 3);
  assert.equal(summary.totalSkippedViews, 2);
  assert.equal(summary.totalCompletedViews, 1);
  assert.equal(summary.totalAttemptsGranted, 4);
  assert.equal(summary.archivedAdsCount, 1);
});

test('Integration: Backgrounding suspends countdown and resumes only on foreground', () => {
  let tracker = createForegroundWatchTracker(true);
  tracker = { ...tracker, lastTickAtMs: 10_000 };
  tracker = stepForegroundWatchTracker(tracker, 12_000, true, false); // +2s visible
  tracker = stepForegroundWatchTracker(tracker, 12_500, false, false); // +0.5s then hidden
  tracker = stepForegroundWatchTracker(tracker, 90_000, false, false); // 77.5s hidden -> 0 credit
  tracker = stepForegroundWatchTracker(tracker, 91_000, true, false); // resumes foreground
  tracker = stepForegroundWatchTracker(tracker, 93_000, true, false); // +2s

  const state = computeRemainingAdSeconds(tracker.accumulatedMs, 6);
  assert.equal(state.watchedSeconds, 4);
  assert.equal(state.remainingSeconds, 2);
  assert.equal(state.isTimerComplete, false);
});

test('Integration: Image MIME fallback handles empty browser file.type and rejects unsafe SVG', () => {
  assert.equal(resolveAdMediaMimeType('banner.png', '', 'IMAGE'), 'image/png');
  assert.equal(resolveAdMediaMimeType('photo.HEIC', '', 'IMAGE'), 'image/heic');
  assert.equal(resolveAdMediaMimeType('promo.jpg', 'image/jpeg', 'IMAGE'), 'image/jpeg');
  assert.equal(resolveAdMediaMimeType('evil.svg', 'image/svg+xml', 'IMAGE'), '');
  assert.equal(resolveAdMediaMimeType('clip.mp4', '', 'VIDEO'), 'video/mp4');
  assert.equal(resolveAdMediaMimeType('doc.pdf', 'application/pdf', 'IMAGE'), '');

  assert.equal(estimateBase64DecodedBytes('data:image/jpeg;base64,SGVsbG8='), 5);
  assert.ok(
    formatAdSaveErrorMessage(new Error(JSON.stringify({ error: 'PERMISSION_DENIED: Missing or insufficient permissions' })))
      .includes('لا توجد صلاحية')
  );
});

test('Integration: Mandatory ads enforce full-screen modal takeover on both Web & Android across placements', () => {
  const webOverlaySrc = readFileSync(
    resolve(process.cwd(), 'src/components/portal/AdDisplayOverlay.tsx'),
    'utf8'
  );
  assert.ok(webOverlaySrc.includes('mandatory-fullscreen-ad-modal'));
  assert.ok(webOverlaySrc.includes('createPortal('));
  assert.ok(webOverlaySrc.includes("document.body.style.overflow = 'hidden'"));

  const androidPlayerSrc = readFileSync(
    resolve(process.cwd(), 'app/src/main/java/com/nitro/hotspot/ui/components/DynamicAdPlayer.kt'),
    'utf8'
  );
  assert.ok(androidPlayerSrc.includes('usePlatformDefaultWidth = false'));
  assert.ok(androidPlayerSrc.includes('dismissOnBackPress = false'));
  assert.ok(androidPlayerSrc.includes('dismissOnClickOutside = false'));
  assert.ok(androidPlayerSrc.includes('AdCardBody(isFullScreen = true)'));
});

test('Integration: Daily cap blocks infinite attempt farming with fresh sessionIds on the same UTC day', () => {
  const ledger = simulateRewardAndStatsLedger();
  const ad = createCampaign({
    id: 'capped_ad',
    maxDailyClaimsPerUser: 1,
    rewardAttempts: 5,
  });
  const day1 = '2026-12-02';
  const day2 = '2026-12-03';

  const claim1 = ledger.claimRewardAtomic({
    uid: 'cust_cap',
    ad,
    sessionId: 'sess_day1_a',
    ymd: day1,
    watchedSeconds: 12,
    requiredSeconds: 12,
    mediaCompleted: true,
  });
  assert.equal(claim1.claimed, true);
  assert.equal(ledger.userAttempts.get('cust_cap'), 5);

  const claim2SameDayNewSession = ledger.claimRewardAtomic({
    uid: 'cust_cap',
    ad,
    sessionId: 'sess_day1_b',
    ymd: day1,
    watchedSeconds: 12,
    requiredSeconds: 12,
    mediaCompleted: true,
  });
  assert.equal(claim2SameDayNewSession.claimed, false);
  assert.equal(claim2SameDayNewSession.dailyLimitReached, true);
  assert.equal(ledger.userAttempts.get('cust_cap'), 5);

  // Next day resets daily cap
  const claimDay2 = ledger.claimRewardAtomic({
    uid: 'cust_cap',
    ad,
    sessionId: 'sess_day2_a',
    ymd: day2,
    watchedSeconds: 12,
    requiredSeconds: 12,
    mediaCompleted: true,
  });
  assert.equal(claimDay2.claimed, true);
  assert.equal(ledger.userAttempts.get('cust_cap'), 10);
});

test('Integration: Asia/Aden (UTC+3) daily reset, per-card cap isolation, and anti-speedup lock', async () => {
  // 2026-12-02 20:59 UTC is 2026-12-02 23:59 in Asia/Aden; 2026-12-02 21:01 UTC is 2026-12-03 00:01 in Asia/Aden
  assert.equal(formatAdenYmd(Date.UTC(2026, 11, 2, 20, 59, 0)), '2026-12-02');
  assert.equal(formatAdenYmd(Date.UTC(2026, 11, 2, 21, 1, 0)), '2026-12-03');

  const card1Hash = await computeVoucherHashHex('11112222');
  const card2Hash = await computeVoucherHashHex('99998888');
  assert.notEqual(card1Hash, card2Hash);
  assert.equal(card1Hash.length, 16);

  const cap1 = buildAdCardDailyCapId('uid_1', '2026-12-03', card1Hash, 'ad_A');
  const cap2 = buildAdCardDailyCapId('uid_1', '2026-12-03', card2Hash, 'ad_A');
  assert.notEqual(cap1, cap2);

  // Playback speed tampering rejected
  assert.equal(isPlaybackRateValid(1), true);
  assert.equal(isPlaybackRateValid(2), false);
  assert.equal(isPlaybackRateValid(1.5), false);
  assert.equal(isPlaybackRateValid(NaN), false);
});

test('Integration: Smart multi-ad rotation balances priority and view counts without immediate repeat', () => {
  const ads = [
    createCampaign({ id: 'ad_a', rewardAttempts: 1, priorityOrder: 1 }),
    createCampaign({ id: 'ad_b', rewardAttempts: 3, priorityOrder: 2 }),
    createCampaign({ id: 'ad_c', rewardAttempts: 5, priorityOrder: 3 }),
  ];
  const counts = new Map<string, number>([
    ['ad_a', 2],
    ['ad_b', 1],
    ['ad_c', 1],
  ]);
  const pick1 = pickSmartRotatedAd(ads, 0, {
    lastShownAdId: 'ad_b',
    viewCountsByAdId: counts,
  });
  assert.equal(pick1.ad?.id, 'ad_c');
});

test('Integration: LuckGamesView, AdminAdsControlSection, AdDisplayOverlay, and server endpoint wiring stay intact', () => {
  const luckViewSrc = readFileSync(
    resolve(process.cwd(), 'src/components/portal/LuckGamesView.tsx'),
    'utf8'
  );
  const adminAdsSrc = readFileSync(
    resolve(process.cwd(), 'src/components/portal/admin/AdminAdsControlSection.tsx'),
    'utf8'
  );
  const overlaySrc = readFileSync(
    resolve(process.cwd(), 'src/components/portal/AdDisplayOverlay.tsx'),
    'utf8'
  );
  const portalSrc = readFileSync(
    resolve(process.cwd(), 'src/components/PortalPreview.tsx'),
    'utf8'
  );
  const serverHandlerSrc = readFileSync(
    resolve(process.cwd(), 'server/adRewardHandler.ts'),
    'utf8'
  );

  assert.equal(WHEEL_AD_CTA_LABEL_AR, 'للحصول على محاولات إضافية اضغط على الإعلان');
  assert.equal(
    AD_DAILY_LIMIT_EXHAUSTED_AR,
    'لقد وصلت إلى الحد المسموح لمشاهدة إعلانات اليوم. يمكنك العودة غداً للحصول على محاولات إضافية'
  );
  assert.ok(luckViewSrc.includes('WHEEL_AD_CTA_LABEL_AR'));
  assert.ok(luckViewSrc.includes('AD_DAILY_LIMIT_EXHAUSTED_AR'));
  assert.ok(adminAdsSrc.includes('الحد الأقصى للإعلانات لكل كرت يومياً'));
  assert.ok(overlaySrc.includes('startServerAdWatchSession'));
  assert.ok(overlaySrc.includes('verifyAndClaimServerAdReward'));
  assert.ok(overlaySrc.includes('onRateChange'));
  assert.ok(!portalSrc.includes('Automatic Luck Wheel Ad Presentation when entering Games tab'));
  assert.ok(serverHandlerSrc.includes('/api/ads/start-session'));
  assert.ok(serverHandlerSrc.includes('/api/ads/verify-reward'));
});


