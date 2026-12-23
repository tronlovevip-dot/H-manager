import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildLossShatterShards,
  buildPrizeSignatureList,
  DEFAULT_SCRATCH_REVEAL_THRESHOLD,
  interpolateScratchPoints,
  resolveAirborneCardTiming,
  resolveNextAirborneCardPhase,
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
  // Before user gesture, spin/scratch/loss/win do not play
  assert.equal(engine.playCardSpin(), false);
  assert.equal(engine.playScratch(16), false);
  assert.equal(engine.playLossReveal(), false);
  assert.equal(engine.playWinCelebration(), false);

  // Toggling mute silences all effects cleanly
  const nowMuted = engine.toggleMute();
  assert.equal(nowMuted, true);
  assert.equal(engine.isMuted(), true);
  assert.equal(engine.playCardSelect(), false);
  assert.equal(engine.playCardSpin(), false);
  assert.equal(engine.playCopyCode(), false);
  engine.dispose();
});

test('resolveAirborneCardTiming adapts spin, settle flip, and dissolve fade durations across performance profiles', () => {
  const reduced = resolveAirborneCardTiming({
    reducedMotion: true,
    lowPowerMode: true,
  });
  assert.equal(reduced.spinCycleMs, 0);
  assert.ok(reduced.minSpinMs <= 200);
  assert.ok(reduced.settleFlipMs <= 200);
  assert.ok(reduced.dissolveFadeMs >= 200);

  const lowPower = resolveAirborneCardTiming({
    reducedMotion: false,
    lowPowerMode: true,
  });
  assert.ok(lowPower.minSpinMs >= 700 && lowPower.minSpinMs < 1000);
  assert.ok(lowPower.settleFlipMs >= 400);
  assert.ok(lowPower.spinCycleMs > 0);
  assert.ok(lowPower.dissolveFadeMs >= 600);

  const full = resolveAirborneCardTiming({
    reducedMotion: false,
    lowPowerMode: false,
  });
  assert.ok(full.minSpinMs > lowPower.minSpinMs);
  assert.ok(full.settleFlipMs > lowPower.settleFlipMs);
  assert.ok(full.spinCycleMs > 0 && full.spinCycleMs < lowPower.spinCycleMs);
  assert.ok(full.dissolveFadeMs >= lowPower.dissolveFadeMs);
});

test('resolveNextAirborneCardPhase enforces authoritative server confirmation + min spin before settling & revealing', () => {
  // Already revealed card opens immediately in REVEALED without re-spinning
  assert.equal(
    resolveNextAirborneCardPhase({
      alreadyRevealedInitial: true,
      hasConfirmedRecord: false,
      hasServerError: false,
      minSpinElapsed: false,
      settleCompleted: false,
    }),
    'REVEALED'
  );

  // Server confirmed early, but minimum airborne spin has not elapsed -> keep spinning
  assert.equal(
    resolveNextAirborneCardPhase({
      alreadyRevealedInitial: false,
      hasConfirmedRecord: true,
      hasServerError: false,
      minSpinElapsed: false,
      settleCompleted: false,
    }),
    'AIRBORNE_SPIN'
  );

  // Minimum spin elapsed, but server has not responded yet -> keep spinning
  assert.equal(
    resolveNextAirborneCardPhase({
      alreadyRevealedInitial: false,
      hasConfirmedRecord: false,
      hasServerError: false,
      minSpinElapsed: true,
      settleCompleted: false,
    }),
    'AIRBORNE_SPIN'
  );

  // Both server confirmed AND min spin elapsed -> transition to SETTLING_REVEAL flip
  assert.equal(
    resolveNextAirborneCardPhase({
      alreadyRevealedInitial: false,
      hasConfirmedRecord: true,
      hasServerError: false,
      minSpinElapsed: true,
      settleCompleted: false,
    }),
    'SETTLING_REVEAL'
  );

  // Settle flip completed -> REVEALED
  assert.equal(
    resolveNextAirborneCardPhase({
      alreadyRevealedInitial: false,
      hasConfirmedRecord: true,
      hasServerError: false,
      minSpinElapsed: true,
      settleCompleted: true,
    }),
    'REVEALED'
  );

  // Server error takes precedence over spinning
  assert.equal(
    resolveNextAirborneCardPhase({
      alreadyRevealedInitial: false,
      hasConfirmedRecord: false,
      hasServerError: true,
      minSpinElapsed: false,
      settleCompleted: false,
    }),
    'ERROR'
  );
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

  // Nav tab consolidated under هدايا نيترو (no standalone بطائق نيترو tab in BottomNavBar)
  assert.ok(navSrc.includes("id: 'rewards', label: 'هدايا نيترو'"));
  assert.ok(!navSrc.includes("label: 'بطائق نيترو'"));

  // Unified Gift Box rendered in Customer Account & referenced in NitroScratchCardsView
  assert.ok(profileSrc.includes('onOpenGiftBox'));
  assert.ok(profileSrc.includes('الهدايا'));
  assert.ok(portalSrc.includes('GiftBoxModal'));

  const tileSrc = fs.readFileSync(
    path.join(srcRoot, 'components/portal/NitroScratchCardTile.tsx'),
    'utf8'
  );
  const cssSrc = fs.readFileSync(path.join(srcRoot, 'index.css'), 'utf8');

  // Mandatory Arabic UX strings across screen, redesigned collector card, and 3D airborne flip modal
  assert.ok(scratchViewSrc.includes('بطائق نيترو'));
  assert.ok(scratchViewSrc.includes('اختر بطاقتك واكتشف حظك'));
  assert.ok(scratchViewSrc.includes('جوائز نيترو بانتظار اكتشافها'));
  assert.ok(scratchViewSrc.includes('اختر بطاقة لتلتف في الهواء وتكشف نتيجتك'));
  assert.ok(scratchViewSrc.includes('انتهت هذه المجموعة'));
  assert.ok(scratchViewSrc.includes('عرض المزيد'));
  assert.ok(scratchViewSrc.includes('صندوق الهدايا'));
  assert.ok(scratchViewSrc.includes('grid-cols-3'));

  // 3D airborne spin & flip reveal stage
  assert.ok(modalSrc.includes('nitro-airborne-card-rotor'));
  assert.ok(modalSrc.includes('nitro-airborne-scene'));
  assert.ok(modalSrc.includes('البطاقة تلتف في الهواء...'));
  assert.ok(modalSrc.includes('حظ أوفر في المرة القادمة'));
  assert.ok(modalSrc.includes('نسخ الكود'));
  assert.ok(modalSrc.includes('تم نسخ الكود بنجاح'));
  assert.ok(modalSrc.includes('إغلاق'));

  // Redesigned collector card + preserved fade-out/dissolve animation («انميشن التلاشي»)
  assert.ok(tileSrc.includes('اختر البطاقة'));
  assert.ok(tileSrc.includes('nitro-card-dissolve-fade'));
  assert.ok(tileSrc.includes('nitro-loss-shard'));
  assert.ok(cssSrc.includes('@keyframes nitro-airborne-spin-flight'));
  assert.ok(cssSrc.includes('@keyframes nitro-airborne-settle-reveal'));
  assert.ok(cssSrc.includes('@keyframes nitro-card-dissolve-fade'));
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
    scratchViewSrc.includes('}, [effectiveUid, authReadyUid, authEmailVerified, gameEnabled, notifyRemainingAttempts]);'),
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

test('Stacking guard: NitroScratchModal and GiftBoxModal portal to document.body above FloatingSupportButton', () => {
  const srcRoot = path.resolve(process.cwd(), 'src');
  const scratchModalSrc = fs.readFileSync(
    path.join(srcRoot, 'components/portal/NitroScratchModal.tsx'),
    'utf8'
  );
  const giftModalSrc = fs.readFileSync(
    path.join(srcRoot, 'components/portal/GiftBoxModal.tsx'),
    'utf8'
  );
  const supportBtnSrc = fs.readFileSync(
    path.join(srcRoot, 'components/portal/FloatingSupportButton.tsx'),
    'utf8'
  );

  assert.ok(scratchModalSrc.includes("createPortal("));
  assert.ok(scratchModalSrc.includes('z-[90]'));
  assert.ok(giftModalSrc.includes("createPortal("));
  assert.ok(giftModalSrc.includes('z-[90]'));
  assert.ok(supportBtnSrc.includes('z-40'));
});

test('Infinite-spin regression lock: NitroScratchModal reveal lifecycle isolates parent callback updates via refs and single-flight promise', () => {
  const srcRoot = path.resolve(process.cwd(), 'src');
  const scratchModalSrc = fs.readFileSync(
    path.join(srcRoot, 'components/portal/NitroScratchModal.tsx'),
    'utf8'
  );
  const scratchViewSrc = fs.readFileSync(
    path.join(srcRoot, 'components/portal/NitroScratchCardsView.tsx'),
    'utf8'
  );

  // Modal reveal effect must never re-run & cancel when onCommitServerReveal / soundEngine / timing change
  assert.ok(scratchModalSrc.includes('onCommitServerRevealRef.current = onCommitServerReveal'));
  assert.ok(scratchModalSrc.includes('inFlightRevealRef.current'));
  assert.ok(scratchModalSrc.includes('}, [alreadyRevealedInitial, card.cardId]);'));
  assert.ok(
    !scratchModalSrc.includes('}, [alreadyRevealedInitial, card.cardId, onCommitServerReveal, soundEngine, timing.minSpinMs]);'),
    'legacy unstable effect deps that cancel in-flight reveals must never return'
  );
  assert.ok(scratchModalSrc.includes('.catch(() => {'));

  // Parent handler must read activeRoundRef.current so setActiveRound never mutates callback identity mid-flight
  assert.ok(scratchViewSrc.includes('const currentRound = activeRoundRef.current;'));
  assert.ok(scratchViewSrc.includes('[effectiveUid, notifyRemainingAttempts]'));
});

test('Brand logo replacement: Nitro Scratch Cards section renders the clean transparent NITRO logo in unified header form and places utility controls above info logs', () => {
  const rootDir = process.cwd();
  const srcRoot = path.resolve(rootDir, 'src');
  const logoSrc = fs.readFileSync(
    path.join(srcRoot, 'components/portal/NitroCardsBrandLogo.tsx'),
    'utf8'
  );
  const scratchViewSrc = fs.readFileSync(
    path.join(srcRoot, 'components/portal/NitroScratchCardsView.tsx'),
    'utf8'
  );
  const tileSrc = fs.readFileSync(
    path.join(srcRoot, 'components/portal/NitroScratchCardTile.tsx'),
    'utf8'
  );
  const modalSrc = fs.readFileSync(
    path.join(srcRoot, 'components/portal/NitroScratchModal.tsx'),
    'utf8'
  );

  assert.ok(logoSrc.includes('assets/nitro-cards-logo.webp'));
  assert.ok(logoSrc.includes('object-contain'));
  assert.ok(!logoSrc.includes('drop-shadow'));
  assert.ok(
    fs.existsSync(path.join(srcRoot, 'assets/nitro-cards-logo.webp')),
    'Cleaned transparent NITRO logo asset must exist in src/assets/'
  );

  assert.ok(scratchViewSrc.includes('<NitroCardsBrandLogo'));
  assert.ok(tileSrc.includes('<NitroCardsBrandLogo'));
  assert.ok(modalSrc.includes('<NitroCardsBrandLogo'));
  assert.ok(!tileSrc.includes('>NITRO<'));
  assert.ok(!modalSrc.includes('\n                    NITRO\n'));
  assert.ok(!scratchViewSrc.includes('\n              NITRO\n'));

  // Unified header form contains logo + بطائق نيترو + subtitles before the 6-card grid
  const headerIdx = scratchViewSrc.indexOf('data-testid="nitro-cards-brand-header-form"');
  const logoIdx = scratchViewSrc.indexOf('testId="nitro-cards-hero-logo"', headerIdx);
  const titleIdx = scratchViewSrc.indexOf('بطائق نيترو', headerIdx);
  const subtitleIdx = scratchViewSrc.indexOf('اختر بطاقتك واكتشف حظك', headerIdx);
  const gridIdx = scratchViewSrc.indexOf('data-testid="nitro-cards-grid"');
  const toolbarIdx = scratchViewSrc.indexOf('data-testid="nitro-cards-info-toolbar"');
  const prizesBtnIdx = scratchViewSrc.indexOf('data-testid="nitro-my-prizes-toggle-btn"');
  const effectsBtnIdx = scratchViewSrc.indexOf('data-testid="nitro-light-effects-btn"');
  const muteBtnIdx = scratchViewSrc.indexOf('data-testid="nitro-audio-mute-btn"');
  const historyIdx = scratchViewSrc.indexOf('data-testid="nitro-rounds-history-toggle"');

  assert.ok(
    headerIdx > 0 &&
      logoIdx > headerIdx &&
      titleIdx > logoIdx &&
      subtitleIdx > titleIdx &&
      gridIdx > subtitleIdx
  );
  assert.ok(toolbarIdx > gridIdx);
  assert.ok(prizesBtnIdx > toolbarIdx && effectsBtnIdx > toolbarIdx && muteBtnIdx > toolbarIdx);
  assert.ok(historyIdx > muteBtnIdx);
});


