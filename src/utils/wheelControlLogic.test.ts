import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_HOTSPOT_CONFIG } from '../data/defaultConfig';
import {
  applyUnifiedRateToSelectedPrizeTiers,
  buildDynamicCardTiersFromPortal,
  buildDynamicPrizeTiersFromPortal,
  countAvailableGamePrizesByProfile,
  createCustomCardTierRule,
  createCustomPrizeOddsRule,
  matchCardTierBySessionUsage,
  rollServerWheelOutcome,
  validateWheelGovernanceConfig,
  verifyWheelVoucherEligibility,
} from './wheelControlLogic';

test('buildDynamicCardTiersFromPortal extracts real portal tiers and custom used voucher tiers while removing speed-profile ghost tiers', () => {
  const tiers = buildDynamicCardTiersFromPortal({
    packages: DEFAULT_HOTSPOT_CONFIG.packages,
    usedVouchers: [
      {
        id: 'uv_1',
        voucherCode: '9911223344',
        maskedCode: '•••• 3344',
        packageName: 'باقة VIP 5000',
        speedProfile: '8M',
        status: 'ACTIVE',
        firstLoginAtMillis: 1000,
        lastUsedAtMillis: 2000,
        totalBytesUsed: 1000,
        downloadBytesUsed: 800,
        uploadBytesUsed: 200,
        remainBytes: 5000,
        sessionsCount: 1,
      },
      {
        id: 'uv_2',
        voucherCode: '1122334455',
        maskedCode: '•••• 4455',
        packageName: 'عالي/High Speed/4M-8M',
        speedProfile: '4M/8M',
        status: 'ACTIVE',
        firstLoginAtMillis: 1000,
        lastUsedAtMillis: 2000,
        totalBytesUsed: 1000,
        downloadBytesUsed: 800,
        uploadBytesUsed: 200,
        remainBytes: 5000,
        sessionsCount: 1,
      },
      {
        id: 'uv_3',
        voucherCode: '2233445566',
        maskedCode: '•••• 5566',
        packageName: 'بطيئ/Slow Speed/1M-2M',
        speedProfile: '1M/2M',
        status: 'ACTIVE',
        firstLoginAtMillis: 1000,
        lastUsedAtMillis: 2000,
        totalBytesUsed: 1000,
        downloadBytesUsed: 800,
        uploadBytesUsed: 200,
        remainBytes: 5000,
        sessionsCount: 1,
      },
    ],
    existingRules: [
      {
        tierId: 'ghost_high',
        label: 'عالي/High Speed/4M-8M',
        priceLabel: 'عالي/High Speed/4M-8M',
        sizeLabel: 'باقة مخصصة',
        estimatedBytes: 0,
        enabled: false,
        initialAttempts: 1,
      },
      {
        tierId: 'ghost_slow',
        label: 'بطيئ/Slow Speed/1M-2M',
        priceLabel: 'بطيئ/Slow Speed/1M-2M',
        sizeLabel: 'باقة مخصصة',
        estimatedBytes: 0,
        enabled: false,
        initialAttempts: 1,
      },
    ],
  });

  assert.ok(tiers.length >= DEFAULT_HOTSPOT_CONFIG.packages.length + 1);
  assert.ok(tiers.some((t) => t.label.includes('باقة VIP 5000')));
  assert.equal(tiers.some((t) => t.label.includes('4M-8M')), false);
  assert.equal(tiers.some((t) => t.label.includes('1M-2M')), false);
  assert.ok(tiers.every((t) => t.enabled && t.initialAttempts >= 1));
});

test('applyUnifiedRateToSelectedPrizeTiers updates ONLY selected tiers and rejects sums > 100%', () => {
  const rules = buildDynamicPrizeTiersFromPortal({
    prizes: [],
    packages: DEFAULT_HOTSPOT_CONFIG.packages,
  });
  assert.ok(rules.length >= 2);

  const firstId = rules[0].tierId;
  const secondOriginal = { ...rules[1] };

  const okRes = applyUnifiedRateToSelectedPrizeTiers({
    prizeOddsRules: rules,
    selectedTierIds: [firstId],
    unifiedRatePercent: 40,
  });
  assert.equal(okRes.ok, true);
  assert.equal(okRes.nextRules[0].probabilityPercent, 40);
  assert.equal(okRes.nextRules[1].probabilityPercent, secondOriginal.probabilityPercent);
  assert.equal(okRes.nextRules[1].enabled, secondOriginal.enabled);

  const overflowRes = applyUnifiedRateToSelectedPrizeTiers({
    prizeOddsRules: rules,
    selectedTierIds: [rules[0].tierId, rules[1].tierId],
    unifiedRatePercent: 60,
  });
  assert.equal(overflowRes.ok, false);
});

test('validateWheelGovernanceConfig computes exact win/lose split and blocks >100% odds', () => {
  const validCheck = validateWheelGovernanceConfig({
    cardTierRules: [
      {
        tierId: 't1',
        label: 'كرت 200',
        priceLabel: '200 ريال',
        sizeLabel: '700 ميجا',
        estimatedBytes: 700 * 1024 * 1024,
        enabled: true,
        initialAttempts: 2,
      },
    ],
    oddsMode: 'CUSTOM',
    unifiedRatePercent: 25,
    selectedPrizeTierIds: ['p1'],
    prizeOddsRules: [
      { tierId: 'p1', prizeProfile: 'هدية 1G', enabled: true, probabilityPercent: 30 },
      { tierId: 'p2', prizeProfile: 'هدية 2G', enabled: true, probabilityPercent: 15 },
    ],
  });
  assert.equal(validCheck.valid, true);
  assert.equal(validCheck.totalWinProbability, 45);
  assert.equal(validCheck.loseProbability, 55);

  const invalidCheck = validateWheelGovernanceConfig({
    cardTierRules: [],
    oddsMode: 'CUSTOM',
    unifiedRatePercent: 25,
    selectedPrizeTierIds: [],
    prizeOddsRules: [
      { tierId: 'p1', prizeProfile: 'هدية 1G', enabled: true, probabilityPercent: 70 },
      { tierId: 'p2', prizeProfile: 'هدية 2G', enabled: true, probabilityPercent: 40 },
    ],
  });
  assert.equal(invalidCheck.valid, false);
});

test('matchCardTierBySessionUsage and rollServerWheelOutcome behave deterministically', () => {
  const tiers = buildDynamicCardTiersFromPortal({ packages: DEFAULT_HOTSPOT_CONFIG.packages });
  const target = tiers.find((t) => t.estimatedBytes > 0) ?? tiers[0];
  const matched = matchCardTierBySessionUsage({
    totalCardBytes: target.estimatedBytes,
    cardTiers: tiers,
  });
  assert.equal(matched?.tierId, target.tierId);

  const rules = [
    { tierId: 'p1', prizeProfile: 'هدية A', enabled: true, probabilityPercent: 20 },
    { tierId: 'p2', prizeProfile: 'هدية B', enabled: true, probabilityPercent: 10 },
  ];
  assert.deepEqual(
    rollServerWheelOutcome({ prizeOddsRules: rules, randomPercent0To100: 15 }),
    { isWinner: true, wonPrizeProfile: 'هدية A' }
  );
  assert.deepEqual(
    rollServerWheelOutcome({ prizeOddsRules: rules, randomPercent0To100: 25 }),
    { isWinner: true, wonPrizeProfile: 'هدية B' }
  );
  assert.deepEqual(
    rollServerWheelOutcome({ prizeOddsRules: rules, randomPercent0To100: 30 }),
    { isWinner: false, wonPrizeProfile: null }
  );
});

test('verifyWheelVoucherEligibility rejects fake cards and accepts only verified live or recorded vouchers', () => {
  const fakeRes = verifyWheelVoucherEligibility({
    candidateCode: '2989944566',
    activeLiveVoucher: '',
    isActiveVoucherLive: false,
    verifiedUsedVouchers: [{ voucherCode: '77410293' }],
    remainingAttempts: 4,
  });
  assert.equal(fakeRes.verified, false);
  assert.equal(fakeRes.eligible, false);
  assert.ok(fakeRes.reasonAr.includes('غير متصل'));

  const liveRes = verifyWheelVoucherEligibility({
    candidateCode: '77410293',
    activeLiveVoucher: '77410293',
    isActiveVoucherLive: true,
    verifiedUsedVouchers: [],
    remainingAttempts: 2,
  });
  assert.equal(liveRes.verified, true);
  assert.equal(liveRes.eligible, true);

  const usedNoAttempts = verifyWheelVoucherEligibility({
    candidateCode: '88221100',
    activeLiveVoucher: '',
    isActiveVoucherLive: false,
    verifiedUsedVouchers: [{ voucherCode: '88221100' }],
    remainingAttempts: 0,
  });
  assert.equal(usedNoAttempts.verified, true);
  assert.equal(usedNoAttempts.eligible, false);
});

test('matchCardTierBySessionUsage distinguishes >2GB packages, self-heals Int32 clamp, supports time-only cards, and blocks blind fallback', () => {
  const tiers = buildDynamicCardTiersFromPortal({ packages: DEFAULT_HOTSPOT_CONFIG.packages });
  // Simulate legacy Android Int.MAX_VALUE (2147483647) corruption for >2GB tiers
  const corruptedTiers = tiers.map((t) =>
    t.estimatedBytes > 2_147_483_647 ? { ...t, estimatedBytes: 2_147_483_647 } : t
  );

  const match9Gb = matchCardTierBySessionUsage({
    totalCardBytes: 9 * 1024 * 1024 * 1024,
    cardTiers: corruptedTiers,
    allowUnmatchedFallback: false,
  });
  assert.ok(match9Gb?.sizeLabel.includes('9 جيجا'));

  const match37Gb = matchCardTierBySessionUsage({
    totalCardBytes: 37 * 1024 * 1024 * 1024,
    cardTiers: corruptedTiers,
    allowUnmatchedFallback: false,
  });
  assert.ok(match37Gb?.sizeLabel.includes('37 جيجا'));

  // Time-only / unlimited-bytes card (360 hours -> 15-day 2,500 riyal package)
  const matchByTime = matchCardTierBySessionUsage({
    totalCardBytes: 0,
    totalCardSeconds: 360 * 3600,
    speedProfile: '2M/4M',
    cardTiers: tiers,
    allowUnmatchedFallback: false,
  });
  assert.ok(matchByTime?.priceLabel.includes('2,500'));

  // Missing telemetry (0 bytes & 0 seconds & generic speed) must NOT burn grant on cheapest tier
  const noTelemetry = matchCardTierBySessionUsage({
    totalCardBytes: 0,
    totalCardSeconds: 0,
    speedProfile: '1M/2M',
    cardTiers: tiers,
    allowUnmatchedFallback: false,
  });
  assert.equal(noTelemetry, null);
});

test('createCustomCardTierRule validates names, parses bytes/time, and buildDynamicCardTiersFromPortal preserves renamed labels', () => {
  const rejectedEmpty = createCustomCardTierRule({ label: ' ' });
  assert.equal(rejectedEmpty.ok, false);

  const rejectedSpeed = createCustomCardTierRule({ label: 'عالي/High Speed/4M-8M' });
  assert.equal(rejectedSpeed.ok, false);

  const created = createCustomCardTierRule({
    label: 'كرت 300 ريال',
    sizeLabel: '1 جيجا',
    timeLabel: '72 ساعة',
    initialAttempts: 3,
  });
  assert.equal(created.ok, true);
  if (!created.ok) return;
  assert.equal(created.rule.label, 'كرت 300 ريال');
  assert.equal(created.rule.initialAttempts, 3);
  assert.equal(created.rule.estimatedBytes, 1024 * 1024 * 1024);
  assert.equal(created.rule.estimatedSeconds, 72 * 3600);
  assert.ok(created.rule.tierId.startsWith('tier_custom_'));

  // Duplicate custom tier receives a unique tierId
  const duplicate = createCustomCardTierRule({
    label: 'كرت 300 ريال',
    sizeLabel: '1 جيجا',
    existingTierIds: [created.rule.tierId],
  });
  assert.equal(duplicate.ok, true);
  if (duplicate.ok) {
    assert.notEqual(duplicate.rule.tierId, created.rule.tierId);
  }

  // Renamed default package label persists after rebuilding tiers
  const baseTiers = buildDynamicCardTiersFromPortal({
    packages: DEFAULT_HOTSPOT_CONFIG.packages,
  });
  const renamedExisting = [
    { ...baseTiers[0], label: 'كرت 200 معدّل', sizeLabel: '750 ميجا' },
    created.rule,
  ];
  const rebuilt = buildDynamicCardTiersFromPortal({
    packages: DEFAULT_HOTSPOT_CONFIG.packages,
    existingRules: renamedExisting,
  });
  assert.equal(rebuilt[0].label, 'كرت 200 معدّل');
  assert.equal(rebuilt[0].sizeLabel, '750 ميجا');
  assert.ok(rebuilt.some((t) => t.tierId === created.rule.tierId));
});

test('createCustomPrizeOddsRule validates duplicates, countAvailableGamePrizesByProfile ignores welcome pool, and renamed default prizes stay unique', () => {
  const rejectedEmpty = createCustomPrizeOddsRule({ prizeProfile: ' ' });
  assert.equal(rejectedEmpty.ok, false);

  const created = createCustomPrizeOddsRule({
    prizeProfile: 'هدية 300 ريال · 1 جيجا',
    probabilityPercent: 5,
  });
  assert.equal(created.ok, true);
  if (!created.ok) return;
  assert.equal(created.rule.enabled, true);
  assert.equal(created.rule.probabilityPercent, 5);
  assert.ok(created.rule.tierId.startsWith('tier_prize_custom_'));

  const duplicate = createCustomPrizeOddsRule({
    prizeProfile: 'هدية 300 ريال · 1 جيجا',
    existingRules: [created.rule],
  });
  assert.equal(duplicate.ok, false);

  // Rename first default package prize rule and ensure default string is not duplicated back
  const initialPrizeRules = buildDynamicPrizeTiersFromPortal({
    prizes: [],
    packages: DEFAULT_HOTSPOT_CONFIG.packages,
  });
  const renamedFirst = { ...initialPrizeRules[0], prizeProfile: 'هدية كرت 200 خاص' };
  const rebuiltPrizes = buildDynamicPrizeTiersFromPortal({
    prizes: [],
    packages: DEFAULT_HOTSPOT_CONFIG.packages,
    existingRules: [renamedFirst, ...initialPrizeRules.slice(1), created.rule],
  });
  assert.ok(rebuiltPrizes.some((r) => r.prizeProfile === 'هدية كرت 200 خاص'));
  assert.equal(
    rebuiltPrizes.some((r) => r.prizeProfile === initialPrizeRules[0].prizeProfile),
    false
  );
  assert.ok(rebuiltPrizes.some((r) => r.tierId === created.rule.tierId));

  // Only AVAILABLE GAME_PRIZE items count toward per-package stock
  const counts = countAvailableGamePrizesByProfile([
    {
      id: 'p1',
      codeHash: 'h1',
      encryptedCode: 'e1',
      maskedCode: '•••• 1111',
      prizeProfile: 'هدية كرت 200 خاص',
      prizeCategory: 'GAME_PRIZE',
      status: 'AVAILABLE',
      createdAtMillis: 1,
    },
    {
      id: 'p2',
      codeHash: 'h2',
      encryptedCode: 'e2',
      maskedCode: '•••• 2222',
      prizeProfile: 'هدية كرت 200 خاص',
      prizeCategory: 'GAME_PRIZE',
      status: 'ASSIGNED',
      createdAtMillis: 2,
    },
    {
      id: 'p3',
      codeHash: 'h3',
      encryptedCode: 'e3',
      maskedCode: '•••• 3333',
      prizeProfile: 'هدية كرت 200 خاص',
      prizeCategory: 'NEW_USER_WELCOME',
      status: 'AVAILABLE',
      createdAtMillis: 3,
    },
  ]);
  assert.equal(counts['هدية كرت 200 خاص'], 1);
});

