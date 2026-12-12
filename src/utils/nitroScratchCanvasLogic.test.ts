import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildLossShatterShards,
  buildPrizeSignatureList,
  DEFAULT_SCRATCH_REVEAL_THRESHOLD,
  interpolateScratchPoints,
  resolveNitroEffectsPerformanceProfile,
  ScratchCoverageTracker,
  shouldShowScratchGridSpinner,
} from './nitroScratchCanvasLogic';
import { NitroScratchSoundEngine } from './nitroScratchAudio';

test('ScratchCoverageTracker: single tap NEVER triggers server reveal or threshold completion', () => {
  const tracker = new ScratchCoverageTracker({
    width: 240,
    height: 240,
    revealThreshold: DEFAULT_SCRATCH_REVEAL_THRESHOLD,
  });

  // Tap down and up at same spot
  tracker.beginStroke({ x: 120, y: 120 });
  const tinyMove = tracker.recordDragTo({ x: 120.4, y: 120.2 }, 26);
  tracker.endStroke();

  assert.equal(tinyMove.shouldRequestServerReveal, false);
  assert.equal(tinyMove.hasReachedRevealThreshold, false);
  assert.equal(tracker.hasReachedRevealThreshold(), false);
  assert.equal(tracker.getCoverage(), 0);
});

test('ScratchCoverageTracker: continuous finger scratching crosses default 55% threshold cleanly', () => {
  const tracker = new ScratchCoverageTracker({
    width: 240,
    height: 240,
    cols: 20,
    rows: 20,
    revealThreshold: DEFAULT_SCRATCH_REVEAL_THRESHOLD,
  });

  // Sweep horizontally across 6 rows with a 28px brush radius
  for (let row = 0; row < 6; row++) {
    const y = 24 + row * 38;
    tracker.beginStroke({ x: 16, y });
    for (let x = 36; x <= 224; x += 24) {
      tracker.recordDragTo({ x, y }, 28);
    }
    tracker.endStroke();
  }

  assert.ok(
    tracker.getCoverage() >= DEFAULT_SCRATCH_REVEAL_THRESHOLD,
    `Expected coverage >= 0.55, got ${tracker.getCoverage()}`
  );
  assert.equal(tracker.hasReachedRevealThreshold(), true);
});

test('ScratchCoverageTracker: respects custom higher reveal threshold (e.g. 75%)', () => {
  const tracker = new ScratchCoverageTracker({
    width: 200,
    height: 200,
    cols: 20,
    rows: 20,
    revealThreshold: 0.75,
  });

  // Scratch only top half (~50%)
  for (let y = 20; y <= 90; y += 22) {
    tracker.beginStroke({ x: 15, y });
    for (let x = 35; x <= 185; x += 25) {
      tracker.recordDragTo({ x, y }, 20);
    }
    tracker.endStroke();
  }

  assert.ok(tracker.getCoverage() > 0.35 && tracker.getCoverage() < 0.75);
  assert.equal(tracker.hasReachedRevealThreshold(), false);
});

test('interpolateScratchPoints produces smooth intermediate samples for long swipes', () => {
  const pts = interpolateScratchPoints({ x: 0, y: 0 }, { x: 100, y: 0 }, 10);
  assert.equal(pts.length, 10);
  assert.deepEqual(pts[pts.length - 1], { x: 100, y: 0 });
});

test('resolveNitroEffectsPerformanceProfile adapts to reduced-motion, low-power toggle, low hardware, and full mode', () => {
  const reduced = resolveNitroEffectsPerformanceProfile({
    prefersReducedMotion: true,
    hardwareConcurrency: 8,
  });
  assert.equal(reduced.reducedMotion, true);
  assert.equal(reduced.winParticleCount, 0);
  assert.equal(reduced.shatterShardCount, 0);
  assert.equal(reduced.enableShimmer, false);

  const manualLow = resolveNitroEffectsPerformanceProfile({
    prefersReducedMotion: false,
    userLowEffectsToggle: true,
    hardwareConcurrency: 8,
  });
  assert.equal(manualLow.lowPowerMode, true);
  assert.equal(manualLow.enableShimmer, false);
  assert.equal(manualLow.enableBackdropBlur, false);
  assert.ok(manualLow.winParticleCount > 0 && manualLow.winParticleCount < 44);

  const lowHw = resolveNitroEffectsPerformanceProfile({
    prefersReducedMotion: false,
    userLowEffectsToggle: false,
    hardwareConcurrency: 4,
  });
  assert.equal(lowHw.lowPowerMode, true);

  const full = resolveNitroEffectsPerformanceProfile({
    prefersReducedMotion: false,
    userLowEffectsToggle: false,
    hardwareConcurrency: 8,
    deviceMemoryGb: 8,
  });
  assert.equal(full.lowPowerMode, false);
  assert.equal(full.enableShimmer, true);
  assert.equal(full.enableBackdropBlur, true);
  assert.equal(full.winParticleCount, 44);
  assert.equal(full.shatterShardCount, 20);
});

test('buildLossShatterShards generates bounded luminous shards and 0 when count is 0', () => {
  assert.equal(buildLossShatterShards(0).length, 0);
  const shards = buildLossShatterShards(16);
  assert.equal(shards.length, 16);
  for (const s of shards) {
    assert.ok(s.sizePx >= 6 && s.sizePx <= 16);
    assert.ok(s.color.startsWith('#'));
  }
});

test('NitroScratchSoundEngine respects mute state and never plays before user gesture', () => {
  const engine = new NitroScratchSoundEngine(false);
  assert.equal(engine.isMuted(), false);
  // Before user gesture, scratch/loss/win do not play
  assert.equal(engine.playScratch(16), false);
  assert.equal(engine.playLossReveal(), false);
  assert.equal(engine.playWinCelebration(), false);

  // Toggling mute silences all effects cleanly
  const nowMuted = engine.toggleMute();
  assert.equal(nowMuted, true);
  assert.equal(engine.isMuted(), true);
  assert.equal(engine.playCardSelect(), false);
  assert.equal(engine.playCopyCode(), false);
  engine.dispose();
});

test('Integration guard: Nitro Scratch Cards UI replaces Luck Wheel cleanly with all mandatory Arabic copy', () => {
  const srcRoot = path.resolve(process.cwd(), 'src');
  const luckGamesSrc = fs.readFileSync(
    path.join(srcRoot, 'components/portal/LuckGamesView.tsx'),
    'utf8'
  );
  const scratchViewSrc = fs.readFileSync(
    path.join(srcRoot, 'components/portal/NitroScratchCardsView.tsx'),
    'utf8'
  );
  const modalSrc = fs.readFileSync(
    path.join(srcRoot, 'components/portal/NitroScratchModal.tsx'),
    'utf8'
  );
  const navSrc = fs.readFileSync(
    path.join(srcRoot, 'components/portal/BottomNavBar.tsx'),
    'utf8'
  );

  const profileSrc = fs.readFileSync(
    path.join(srcRoot, 'components/portal/ProfileAuthView.tsx'),
    'utf8'
  );
  const portalSrc = fs.readFileSync(
    path.join(srcRoot, 'components/PortalPreview.tsx'),
    'utf8'
  );

  // Old wheel is removed from LuckGamesView
  assert.ok(!luckGamesSrc.includes('LuckWheelCanvas'));
  assert.ok(luckGamesSrc.includes('NitroScratchCardsView'));

  // Nav tab updated to بطائق نيترو
  assert.ok(navSrc.includes("label: 'بطائق نيترو'"));

  // Unified Gift Box rendered in Customer Account & referenced in NitroScratchCardsView
  assert.ok(profileSrc.includes('onOpenGiftBox'));
  assert.ok(profileSrc.includes('الهدايا'));
  assert.ok(portalSrc.includes('GiftBoxModal'));

  // Mandatory Arabic UX strings across screen & modal
  assert.ok(scratchViewSrc.includes('بطائق نيترو'));
  assert.ok(scratchViewSrc.includes('اختر بطاقتك واكتشف حظك'));
  assert.ok(scratchViewSrc.includes('جوائز نيترو بانتظار اكتشافها'));
  assert.ok(scratchViewSrc.includes('اضغط على البطاقة واسحب بإصبعك لكشف النتيجة'));
  assert.ok(scratchViewSrc.includes('انتهت هذه المجموعة'));
  assert.ok(scratchViewSrc.includes('عرض المزيد'));
  assert.ok(scratchViewSrc.includes('صندوق الهدايا'));
  assert.ok(scratchViewSrc.includes('grid-cols-3'));

  assert.ok(modalSrc.includes('اسحب بإصبعك للكشط'));
  assert.ok(modalSrc.includes('destination-out'));
  assert.ok(modalSrc.includes('حظ أوفر في المرة القادمة'));
  assert.ok(modalSrc.includes('نسخ الكود'));
  assert.ok(modalSrc.includes('تم نسخ الكود بنجاح'));
  assert.ok(modalSrc.includes('إغلاق'));
});

test('Anti-flicker guard: grid spinner stays hidden once an active round exists & gift signatures deduplicate state updates', () => {
  assert.equal(
    shouldShowScratchGridSpinner({ isLoadingRound: true, hasActiveRound: false }),
    true
  );
  assert.equal(
    shouldShowScratchGridSpinner({ isLoadingRound: true, hasActiveRound: true }),
    false
  );
  assert.equal(
    shouldShowScratchGridSpinner({ isLoadingRound: false, hasActiveRound: true }),
    false
  );

  const sigA = buildPrizeSignatureList([
    {
      prizeDeliveryId: 'del_1',
      status: 'DELIVERED',
      hiddenByCustomer: false,
      prizeCode: 'NTR-100',
    },
  ]);
  const sigB = buildPrizeSignatureList([
    {
      prizeDeliveryId: 'del_1',
      status: 'DELIVERED',
      hiddenByCustomer: false,
      prizeCode: 'NTR-100',
    },
  ]);
  const sigHidden = buildPrizeSignatureList([
    {
      prizeDeliveryId: 'del_1',
      status: 'DELIVERED',
      hiddenByCustomer: true,
      prizeCode: 'NTR-100',
    },
  ]);

  assert.equal(sigA, sigB);
  assert.notEqual(sigA, sigHidden);
});

test('Anti-flicker regression lock: NitroScratchCardsView bootstrap effect never depends on parent callback props', () => {
  const srcRoot = path.resolve(process.cwd(), 'src');
  const scratchViewSrc = fs.readFileSync(
    path.join(srcRoot, 'components/portal/NitroScratchCardsView.tsx'),
    'utf8'
  );
  const portalSrc = fs.readFileSync(
    path.join(srcRoot, 'components/PortalPreview.tsx'),
    'utf8'
  );

  assert.ok(
    scratchViewSrc.includes('}, [userUid, gameEnabled, notifyRemainingAttempts]);'),
    'bootstrap useEffect must stay decoupled from unstable parent callbacks'
  );
  assert.ok(
    !scratchViewSrc.includes('}, [gameEnabled, onRemainingAttemptsChange, refreshMyPrizesAndHistory]);'),
    'legacy unstable dependency array must never return'
  );
  assert.ok(
    scratchViewSrc.includes('shouldShowScratchGridSpinner({'),
    'grid loading state must use shouldShowScratchGridSpinner'
  );
  assert.ok(
    portalSrc.includes('onRemainingAttemptsChange={stableOnRemainingAttemptsChange}'),
    'PortalPreview must pass a stable memoized attempts handler to LuckGamesView'
  );
});

