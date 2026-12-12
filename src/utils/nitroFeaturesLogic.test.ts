import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeWheelSpinKinematics,
  computeWheelTargetAngle,
  cycleVoucherStatus,
  filterUsageRecordsByPeriod,
  formatCompactArabicDuration,
  isWinGiftVoucher,
  normalizeYemenMobile,
  pickWheelLandingSliceIndex,
  validateYemenMobile,
  WHEEL_SLICES,
} from './nitroFeaturesLogic';

test('normalizes and validates Yemen Mobile 77 numbers strictly', () => {
  assert.equal(normalizeYemenMobile('+967 771 234 567'), '771234567');
  assert.equal(normalizeYemenMobile('00967٧٧١٢٣٤٥٦٧'), '771234567');

  assert.equal(validateYemenMobile('+967771234567').valid, true);
  assert.equal(validateYemenMobile('731234567').valid, false);
  assert.equal(validateYemenMobile('7712345').valid, false);
});

test('detects WIN gift vouchers and cycles statuses cleanly', () => {
  assert.equal(isWinGiftVoucher('WIN778901'), true);
  assert.equal(isWinGiftVoucher('win_2026'), true);
  assert.equal(isWinGiftVoucher('77410293'), false);

  assert.equal(cycleVoucherStatus('ACTIVE'), 'SAVED');
  assert.equal(cycleVoucherStatus('SAVED'), 'EXHAUSTED');
  assert.equal(cycleVoucherStatus('EXHAUSTED'), 'ACTIVE');
});

test('filters daily, weekly, and monthly usage records accurately', () => {
  const now = new Date('2026-11-18T12:00:00Z').getTime();
  const sample = [
    { date: '2026-10-01', voucherCode: 'A', bytesUsed: 100, secondsUsed: 60 },
    { date: '2026-10-25', voucherCode: 'A', bytesUsed: 200, secondsUsed: 120 },
    { date: '2026-11-14', voucherCode: 'B', bytesUsed: 300, secondsUsed: 180 },
    { date: '2026-11-18', voucherCode: 'B', bytesUsed: 400, secondsUsed: 240 },
  ];

  assert.equal(filterUsageRecordsByPeriod(sample, 'daily', now).length, 1);
  assert.equal(filterUsageRecordsByPeriod(sample, 'weekly', now).length, 2);
  assert.equal(filterUsageRecordsByPeriod(sample, 'monthly', now).length, 3);
  assert.equal(formatCompactArabicDuration(3665), '1 ساعة 1 دقيقة');
});

test('wheel target angle always lands on matching win or lose slice', () => {
  for (let seed = 0; seed < 8; seed++) {
    const winAngle = computeWheelTargetAngle(0, true, 6, seed);
    const winIdx = pickWheelLandingSliceIndex(winAngle);
    assert.equal(WHEEL_SLICES[winIdx].isWinSlice, true);

    const loseAngle = computeWheelTargetAngle(winAngle, false, 5, seed);
    const loseIdx = pickWheelLandingSliceIndex(loseAngle);
    assert.equal(WHEEL_SLICES[loseIdx].isWinSlice, false);
  }
});

test('computeWheelSpinKinematics decelerates smoothly to exact target angle and slice', () => {
  const targetAngle = computeWheelTargetAngle(0, true, 6, 3);
  const start = computeWheelSpinKinematics({
    startAngleDeg: 0,
    targetAngleDeg: targetAngle,
    rawProgress: 0,
  });
  const mid = computeWheelSpinKinematics({
    startAngleDeg: 0,
    targetAngleDeg: targetAngle,
    rawProgress: 0.4,
  });
  const end = computeWheelSpinKinematics({
    startAngleDeg: 0,
    targetAngleDeg: targetAngle,
    rawProgress: 1,
  });

  assert.equal(start.currentAngleDeg, 0);
  assert.equal(start.velocityFactor, 1);
  assert.equal(start.settledGlow, 0);
  assert.ok(mid.currentAngleDeg > 0 && mid.currentAngleDeg < targetAngle);
  assert.ok(mid.velocityFactor > 0 && mid.velocityFactor < 1);
  assert.equal(end.currentAngleDeg, targetAngle);
  assert.equal(end.velocityFactor, 0);
  assert.equal(end.settledGlow, 1);
  assert.equal(WHEEL_SLICES[end.activeSliceIndex].isWinSlice, true);
});

import {
  applyTacticalKeypadAction,
  buildSegmentedVoucherSlots,
  evaluateSessionToastThresholds,
  getDataSaverHudStatus,
  getNitroIgnitionState,
  getVoucherHudGlowState,
} from './hudThemeLogic';

test('computes voucher HUD glow state deterministically', () => {
  assert.equal(
    getVoucherHudGlowState({ valueLength: 0, isFocused: false, isValid: false, showError: false }),
    'idle'
  );
  assert.equal(
    getVoucherHudGlowState({ valueLength: 0, isFocused: true, isValid: false, showError: false }),
    'focused'
  );
  assert.equal(
    getVoucherHudGlowState({ valueLength: 3, isFocused: true, isValid: false, showError: false }),
    'typing'
  );
  assert.equal(
    getVoucherHudGlowState({ valueLength: 8, isFocused: false, isValid: true, showError: false }),
    'valid'
  );
  assert.equal(
    getVoucherHudGlowState({ valueLength: 2, isFocused: true, isValid: false, showError: true }),
    'error'
  );
});

test('buildSegmentedVoucherSlots and applyTacticalKeypadAction handle digits, backspace, paste, and neon pulse index', () => {
  const step1 = applyTacticalKeypadAction('', { type: 'digit', digit: '٧' });
  assert.equal(step1.nextValue, '7');
  assert.equal(step1.pulsedIndex, 0);

  const step2 = applyTacticalKeypadAction(step1.nextValue, { type: 'digit', digit: '8' });
  assert.equal(step2.nextValue, '78');
  assert.equal(step2.pulsedIndex, 1);

  const slots = buildSegmentedVoucherSlots(step2.nextValue, 8, 12, step2.pulsedIndex);
  assert.equal(slots.length, 8);
  assert.equal(slots[0].char, '7');
  assert.equal(slots[0].isFilled, true);
  assert.equal(slots[1].char, '8');
  assert.equal(slots[1].isPulsing, true);
  assert.equal(slots[2].isCursor, true);

  const backspaced = applyTacticalKeypadAction(step2.nextValue, { type: 'backspace' });
  assert.equal(backspaced.nextValue, '7');

  const pasted = applyTacticalKeypadAction('', {
    type: 'paste',
    text: 'WIN ٨٤٢٩١٠',
  });
  assert.equal(pasted.nextValue, 'WIN842910');
  assert.equal(pasted.pulsedIndex, 8);

  const cleared = applyTacticalKeypadAction(pasted.nextValue, { type: 'clear' });
  assert.equal(cleared.nextValue, '');
  assert.equal(cleared.pulsedIndex, null);
});

test('getNitroIgnitionState transitions across standby, charging, armed, igniting, and fault', () => {
  const standby = getNitroIgnitionState({
    valueLength: 0,
    isValid: false,
    isConnecting: false,
    showError: false,
  });
  assert.equal(standby.mode, 'standby');
  assert.equal(standby.isReady, false);

  const charging = getNitroIgnitionState({
    valueLength: 2,
    isValid: false,
    isConnecting: false,
    showError: false,
  });
  assert.equal(charging.mode, 'charging');
  assert.equal(charging.isReady, false);

  const armed = getNitroIgnitionState({
    valueLength: 8,
    isValid: true,
    isConnecting: false,
    showError: false,
  });
  assert.equal(armed.mode, 'armed');
  assert.equal(armed.isReady, true);
  assert.equal(armed.codeEn, 'IGNITION READY');

  const igniting = getNitroIgnitionState({
    valueLength: 8,
    isValid: true,
    isConnecting: true,
    showError: false,
  });
  assert.equal(igniting.mode, 'igniting');
  assert.equal(igniting.chargePercent, 100);
});

test('evaluateSessionToastThresholds emits quota and time alerts once per threshold key', () => {
  const totalBytes = 1000 * 1024 * 1024;
  // Low quota + expiring time
  const eval1 = evaluateSessionToastThresholds({
    remainBytes: 80 * 1024 * 1024,
    totalBytes,
    remainSeconds: 600,
    voucherCode: '77410293',
    triggeredKeys: [],
    nowMillis: 1700000000000,
  });
  assert.equal(eval1.newToasts.length, 2);
  assert.equal(eval1.newToasts[0].category, 'QUOTA_LOW');
  assert.equal(eval1.newToasts[1].category, 'TIME_EXPIRING');

  // Re-evaluating with same triggeredKeys produces zero duplicate toasts
  const evalDup = evaluateSessionToastThresholds({
    remainBytes: 80 * 1024 * 1024,
    totalBytes,
    remainSeconds: 590,
    voucherCode: '77410293',
    triggeredKeys: eval1.nextTriggeredKeys,
    nowMillis: 1700000005000,
  });
  assert.equal(evalDup.newToasts.length, 0);

  // Depleting quota to 0 and time to 0 triggers QUOTA_EXHAUSTED and TIME_EXPIRED
  const evalZero = evaluateSessionToastThresholds({
    remainBytes: 0,
    totalBytes,
    remainSeconds: 0,
    voucherCode: '77410293',
    triggeredKeys: eval1.nextTriggeredKeys,
    nowMillis: 1700000010000,
  });
  assert.equal(evalZero.newToasts.length, 2);
  assert.equal(evalZero.newToasts[0].category, 'QUOTA_EXHAUSTED');
  assert.equal(evalZero.newToasts[0].severity, 'critical');
  assert.equal(evalZero.newToasts[1].category, 'TIME_EXPIRED');
  assert.equal(evalZero.newToasts[1].severity, 'critical');
});

test('maps DataSaver HUD status cleanly for standby and armed states', () => {
  const off = getDataSaverHudStatus(false);
  assert.equal(off.isArmed, false);
  assert.equal(off.stateLabelAr, 'غير مُفعّل');
  assert.equal(off.statusCodeEn, 'STANDBY');

  const on = getDataSaverHudStatus(true);
  assert.equal(on.isArmed, true);
  assert.equal(on.stateLabelAr, 'مُفعّل');
  assert.equal(on.statusCodeEn, 'SHIELD ARMED');
});

import { computeSpeedShiftVibration } from './hudThemeLogic';

test('computeSpeedShiftVibration scales vibration intensity by speed level and acceleration vs deceleration', () => {
  const ecoToSlow = computeSpeedShiftVibration({
    prevLevelPercent: 20,
    nextLevelPercent: 38,
  });
  assert.equal(ecoToSlow.direction, 'acceleration');
  assert.equal(ecoToSlow.tier, 'light');

  const slowToHigh = computeSpeedShiftVibration({
    prevLevelPercent: 38,
    nextLevelPercent: 80,
  });
  assert.equal(slowToHigh.direction, 'acceleration');
  assert.equal(slowToHigh.tier, 'heavy');
  assert.ok(slowToHigh.amplitudePx > ecoToSlow.amplitudePx);

  const highToNitro = computeSpeedShiftVibration({
    prevLevelPercent: 80,
    nextLevelPercent: 100,
  });
  assert.equal(highToNitro.direction, 'acceleration');
  assert.equal(highToNitro.tier, 'nitro');
  assert.ok(highToNitro.amplitudePx > slowToHigh.amplitudePx);
  assert.ok(highToNitro.keyframesScale[1] > 1.03);

  const nitroToEco = computeSpeedShiftVibration({
    prevLevelPercent: 100,
    nextLevelPercent: 20,
  });
  assert.equal(nitroToEco.direction, 'deceleration');
  assert.equal(nitroToEco.tier, 'heavy');
  assert.ok(nitroToEco.keyframesScale[1] < 1);
});

import {
  createParticleSeeds,
  getResponsiveParticleCount,
  stepParticle,
} from './particleFieldLogic';

test('computes lightweight responsive particle counts across mobile and desktop', () => {
  assert.equal(getResponsiveParticleCount(390), 24);
  assert.equal(getResponsiveParticleCount(720), 32);
  assert.equal(getResponsiveParticleCount(1440), 44);
});

test('creates bounded particle seeds and wraps coordinates smoothly on step', () => {
  const seeds = createParticleSeeds(24, 390, 844);
  assert.equal(seeds.length, 24);
  for (const p of seeds) {
    assert.ok(p.x >= 0 && p.x <= 390);
    assert.ok(p.y >= 0 && p.y <= 844);
    assert.ok(p.vy < 0);
  }

  const wrappedTop = stepParticle(
    { x: 100, y: -12.5, vx: 0, vy: -1, radius: 1.5, alpha: 0.3, color: '168, 85, 247', phase: 0 },
    390,
    844,
    1
  );
  assert.ok(wrappedTop.y > 844);

  const wrappedRight = stepParticle(
    { x: 405, y: 200, vx: 1, vy: 0, radius: 1.5, alpha: 0.3, color: '168, 85, 247', phase: 0 },
    390,
    844,
    1
  );
  assert.equal(wrappedRight.x, -12);
});

import {
  compareUsageSnapshots,
  computeBlockedAppsSummary,
} from './nitroFeaturesLogic';

test('compareUsageSnapshots compares balance (bytes) and time (seconds) across days and date ranges', () => {
  const records = [
    { date: '2026-11-16', voucherCode: 'A', bytesUsed: 200 * 1024 * 1024, secondsUsed: 3600 },
    { date: '2026-11-17', voucherCode: 'A', bytesUsed: 300 * 1024 * 1024, secondsUsed: 5400 },
    { date: '2026-11-18', voucherCode: 'A', bytesUsed: 150 * 1024 * 1024, secondsUsed: 1800 },
    { date: '2026-11-19', voucherCode: 'A', bytesUsed: 100 * 1024 * 1024, secondsUsed: 1200 },
  ];

  const dayCmp = compareUsageSnapshots({
    records,
    mode: 'day-vs-day',
    dayA: '2026-11-19',
    dayB: '2026-11-17',
  });
  assert.equal(dayCmp.bytesA, 100 * 1024 * 1024);
  assert.equal(dayCmp.bytesB, 300 * 1024 * 1024);
  assert.equal(dayCmp.isSavingBytes, true);
  assert.equal(dayCmp.secondsA, 1200);
  assert.equal(dayCmp.secondsB, 5400);

  const rangeCmp = compareUsageSnapshots({
    records,
    mode: 'range-vs-range',
    rangeA: { start: '2026-11-18', end: '2026-11-19' },
    rangeB: { start: '2026-11-16', end: '2026-11-17' },
  });
  assert.equal(rangeCmp.daysCountA, 2);
  assert.equal(rangeCmp.daysCountB, 2);
  assert.equal(rangeCmp.bytesA, 250 * 1024 * 1024);
  assert.equal(rangeCmp.bytesB, 500 * 1024 * 1024);
  assert.equal(rangeCmp.bytesDeltaPercent, -50);
});

test('computeBlockedAppsSummary calculates blocked app count and saved bytes', () => {
  const items = [
    { id: 'yt', totalBytes: 500 },
    { id: 'tk', totalBytes: 300 },
    { id: 'wa', totalBytes: 200 },
  ];
  const summary = computeBlockedAppsSummary(items, ['yt', 'wa']);
  assert.equal(summary.blockedCount, 2);
  assert.equal(summary.activeCount, 1);
  assert.equal(summary.blockedBytesTotal, 700);
});


