import type { PackageItem } from '../types/hotspot';
import type {
  CardTierAttemptsRule,
  PrizeVoucherRecord,
  UsedVoucherRecord,
  WheelGovernanceConfig,
  WheelOddsMode,
  WheelPrizeOddsRule,
} from '../types/nitroFeatures';

export const DEFAULT_PRIZE_PROFILE_LABEL = 'نيترو هدية 1 جيجا · 4M';
export const DEFAULT_SCRATCH_REVEAL_THRESHOLD_PERCENT = 55;
export const MIN_SCRATCH_REVEAL_THRESHOLD_PERCENT = 20;
export const MAX_SCRATCH_REVEAL_THRESHOLD_PERCENT = 90;

export function clampRevealThresholdPercent(value?: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return DEFAULT_SCRATCH_REVEAL_THRESHOLD_PERCENT;
  }
  return Math.max(
    MIN_SCRATCH_REVEAL_THRESHOLD_PERCENT,
    Math.min(MAX_SCRATCH_REVEAL_THRESHOLD_PERCENT, Math.round(value))
  );
}

export function sanitizeGovernanceTierId(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '_')
    .replace(/[^a-z0-9_\u0600-\u06ff-]/g, '');
  let hash = 2166136261;
  for (let i = 0; i < raw.length; i += 1) {
    hash ^= raw.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const suffix = (hash >>> 0).toString(16).padStart(8, '0');
  const ascii = cleaned.replace(/[^\x00-\x7F]/g, '').replace(/_+/g, '_').replace(/^_+|_+$/g, '');
  return ascii ? `tier_${ascii.slice(0, 24)}_${suffix}` : `tier_${suffix}`;
}

/**
 * Parses Arabic package capacity strings such as:
 * "700 ميجا", "1 جيجا و 800 ميجا", "3 جيجا و 700 ميجا", "9 جيجا", "37 جيجا".
 */
function normalizeArabicDigits(raw: string): string {
  return (raw || '')
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/,/g, '')
    .toLowerCase();
}

export function parseArabicPackageBytes(sizeText: string): number {
  const normalized = normalizeArabicDigits(sizeText);

  let totalBytes = 0;
  const gbMatches = normalized.matchAll(/(\d+(?:\.\d+)?)\s*(?:جيجا|gb|g)/g);
  for (const m of gbMatches) {
    totalBytes += Number(m[1]) * 1024 * 1024 * 1024;
  }
  const mbMatches = normalized.matchAll(/(\d+(?:\.\d+)?)\s*(?:ميجا|mb|m)/g);
  for (const m of mbMatches) {
    totalBytes += Number(m[1]) * 1024 * 1024;
  }
  return Math.max(0, Math.round(totalBytes));
}

export function parseArabicPackageSeconds(timeText: string): number {
  const normalized = normalizeArabicDigits(timeText).replace(/[()]/g, ' ');
  let totalSeconds = 0;
  for (const m of normalized.matchAll(/(\d+(?:\.\d+)?)\s*(?:أيام|ايام|يوم|days|day|d)(?=\s|$)/g)) {
    totalSeconds += Number(m[1]) * 86_400;
  }
  for (const m of normalized.matchAll(/(\d+(?:\.\d+)?)\s*(?:ساعات|ساعة|ساعه|hours|hour|hrs|hr|h)(?=\s|$)/g)) {
    totalSeconds += Number(m[1]) * 3_600;
  }
  for (const m of normalized.matchAll(/(\d+(?:\.\d+)?)\s*(?:دقائق|دقيقة|دقيقه|minutes|minute|mins|min)(?=\s|$)/g)) {
    totalSeconds += Number(m[1]) * 60;
  }
  return Math.max(0, Math.round(totalSeconds));
}

function resolveEffectiveTierBytes(tier: CardTierAttemptsRule): number {
  const parsedFromSize = parseArabicPackageBytes(tier.sizeLabel || '');
  if (parsedFromSize > 0) return parsedFromSize;
  if (typeof tier.estimatedBytes === 'number' && tier.estimatedBytes > 0) {
    return tier.estimatedBytes;
  }
  return parseArabicPackageBytes(tier.label || '');
}

function resolveEffectiveTierSeconds(tier: CardTierAttemptsRule): number {
  const parsedFromTime = parseArabicPackageSeconds(tier.timeLabel || '');
  if (parsedFromTime > 0) return parsedFromTime;
  if (typeof tier.estimatedSeconds === 'number' && tier.estimatedSeconds > 0) {
    return tier.estimatedSeconds;
  }
  return parseArabicPackageSeconds(tier.label || '');
}

export function buildDynamicCardTiersFromPortal(params: {
  packages: PackageItem[];
  usedVouchers?: UsedVoucherRecord[];
  existingRules?: CardTierAttemptsRule[];
}): CardTierAttemptsRule[] {
  const existingById = new Map(
    (params.existingRules ?? []).map((r) => [r.tierId, r])
  );
  const existingByLabel = new Map(
    (params.existingRules ?? []).map((r) => [r.label.trim(), r])
  );

  const out: CardTierAttemptsRule[] = [];
  const seenIds = new Set<string>();

  for (const pkg of params.packages) {
    const priceClean = pkg.price.trim();
    const titleClean = pkg.title.trim();
    const sizeClean = pkg.size.trim();
    const timeClean = (pkg.time || '').trim();
    const label = priceClean ? `كرت ${priceClean} · ${titleClean}` : titleClean;
    const tierId = sanitizeGovernanceTierId(`${priceClean}_${titleClean}_${sizeClean}`);
    const prev = existingById.get(tierId) ?? existingByLabel.get(label);
    const parsedSeconds =
      parseArabicPackageSeconds(timeClean) || parseArabicPackageSeconds(titleClean);

    seenIds.add(tierId);
    out.push({
      tierId,
      label,
      priceLabel: priceClean || titleClean,
      sizeLabel: sizeClean || 'غير محدد',
      estimatedBytes: parseArabicPackageBytes(sizeClean),
      timeLabel: timeClean || prev?.timeLabel || '',
      estimatedSeconds: parsedSeconds || prev?.estimatedSeconds || 0,
      enabled: prev ? prev.enabled : true,
      initialAttempts: prev ? clampNonNegativeInt(prev.initialAttempts, 50) : 1,
    });
  }

  // Also include any distinct packageName discovered in live/used vouchers
  for (const v of params.usedVouchers ?? []) {
    const pkgName = (v.packageName || '').trim();
    if (!pkgName) continue;
    const tierId = sanitizeGovernanceTierId(pkgName);
    if (seenIds.has(tierId)) continue;
    // Skip if already represented by a package title/price
    const alreadyCovered = out.some(
      (item) => item.label.includes(pkgName) || item.priceLabel === pkgName
    );
    if (alreadyCovered) continue;
    const prev = existingById.get(tierId) ?? existingByLabel.get(pkgName);
    seenIds.add(tierId);
    out.push({
      tierId,
      label: pkgName,
      priceLabel: pkgName,
      sizeLabel: 'باقة مخصصة',
      estimatedBytes: parseArabicPackageBytes(pkgName),
      timeLabel: prev?.timeLabel || '',
      estimatedSeconds: prev?.estimatedSeconds || parseArabicPackageSeconds(pkgName),
      enabled: prev ? prev.enabled : true,
      initialAttempts: prev ? clampNonNegativeInt(prev.initialAttempts, 50) : 1,
    });
  }

  // Preserve any custom rule saved previously that isn't duplicate
  for (const prev of params.existingRules ?? []) {
    if (!seenIds.has(prev.tierId)) {
      seenIds.add(prev.tierId);
      out.push({
        ...prev,
        estimatedBytes: resolveEffectiveTierBytes(prev),
        estimatedSeconds: resolveEffectiveTierSeconds(prev),
        initialAttempts: clampNonNegativeInt(prev.initialAttempts, 50),
      });
    }
  }

  return out;
}

export function buildDynamicPrizeTiersFromPortal(params: {
  prizes: PrizeVoucherRecord[];
  packages?: PackageItem[];
  existingRules?: WheelPrizeOddsRule[];
}): WheelPrizeOddsRule[] {
  const existingByProfile = new Map(
    (params.existingRules ?? []).map((r) => [r.prizeProfile.trim(), r])
  );

  const profileNames: string[] = [];
  const seen = new Set<string>();

  const pushUnique = (name: string) => {
    const clean = name.trim();
    if (!clean || seen.has(clean)) return;
    seen.add(clean);
    profileNames.push(clean);
  };

  for (const prize of params.prizes) {
    pushUnique(prize.prizeProfile);
  }
  for (const rule of params.existingRules ?? []) {
    pushUnique(rule.prizeProfile);
  }
  for (const pkg of params.packages ?? []) {
    if (pkg.price.trim()) {
      pushUnique(`هدية ${pkg.price.trim()} · ${pkg.size.trim()}`);
    }
  }
  if (profileNames.length === 0) {
    pushUnique(DEFAULT_PRIZE_PROFILE_LABEL);
  }

  const defaultRate =
    profileNames.length === 1
      ? 25
      : Math.max(5, Math.floor(40 / profileNames.length));

  return profileNames.map((profileName, idx) => {
    const prev = existingByProfile.get(profileName);
    return {
      tierId: prev?.tierId || sanitizeGovernanceTierId(`prize_${profileName}`),
      prizeProfile: profileName,
      enabled: prev ? prev.enabled : idx === 0,
      probabilityPercent: prev
        ? clampProbability(prev.probabilityPercent)
        : idx === 0
        ? defaultRate
        : 0,
    };
  });
}

export function clampNonNegativeInt(value: number, max = 50): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(max, Math.floor(value)));
}

export function clampProbability(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(Math.max(0, Math.min(100, value)) * 100) / 100;
}

export function applyUnifiedRateToSelectedPrizeTiers(params: {
  prizeOddsRules: WheelPrizeOddsRule[];
  selectedTierIds: string[];
  unifiedRatePercent: number;
}): {
  ok: boolean;
  errorAr?: string;
  nextRules: WheelPrizeOddsRule[];
} {
  if (params.selectedTierIds.length === 0) {
    return {
      ok: false,
      errorAr: 'يرجى تحديد فئة جائزة واحدة على الأقل لتطبيق الاحتمال الموحد.',
      nextRules: params.prizeOddsRules,
    };
  }
  if (
    !Number.isFinite(params.unifiedRatePercent) ||
    params.unifiedRatePercent < 0 ||
    params.unifiedRatePercent > 100
  ) {
    return {
      ok: false,
      errorAr: 'نسبة الاحتمال الموحد يجب أن تكون بين 0% و 100%.',
      nextRules: params.prizeOddsRules,
    };
  }

  const rate = clampProbability(params.unifiedRatePercent);
  const selectedSet = new Set(params.selectedTierIds);

  // Only update selected tiers; preserve unselected tiers untouched
  const nextRules = params.prizeOddsRules.map((rule) =>
    selectedSet.has(rule.tierId)
      ? {
          ...rule,
          enabled: rate > 0,
          probabilityPercent: rate,
        }
      : rule
  );

  const totalEnabledSum = nextRules
    .filter((r) => r.enabled)
    .reduce((sum, r) => sum + r.probabilityPercent, 0);

  if (totalEnabledSum > 100.001) {
    return {
      ok: false,
      errorAr: `مجموع احتمالات الفوز (${totalEnabledSum.toFixed(1)}%) يتجاوز 100%. خفّض النسبة أو قلّل الفئات المحددة.`,
      nextRules: params.prizeOddsRules,
    };
  }

  return { ok: true, nextRules };
}

export interface WheelGovernanceValidationResult {
  valid: boolean;
  totalWinProbability: number;
  loseProbability: number;
  errorsAr: string[];
}

export function validateWheelGovernanceConfig(
  config: Pick<
    WheelGovernanceConfig,
    | 'gameEnabled'
    | 'revealThresholdPercent'
    | 'cardTierRules'
    | 'oddsMode'
    | 'unifiedRatePercent'
    | 'selectedPrizeTierIds'
    | 'prizeOddsRules'
  >
): WheelGovernanceValidationResult {
  const errorsAr: string[] = [];

  if (
    config.revealThresholdPercent !== undefined &&
    (!Number.isFinite(config.revealThresholdPercent) ||
      config.revealThresholdPercent < MIN_SCRATCH_REVEAL_THRESHOLD_PERCENT ||
      config.revealThresholdPercent > MAX_SCRATCH_REVEAL_THRESHOLD_PERCENT)
  ) {
    errorsAr.push(
      `نسبة الكشط المطلوبة لكشف البطاقة يجب أن تكون بين ${MIN_SCRATCH_REVEAL_THRESHOLD_PERCENT}% و ${MAX_SCRATCH_REVEAL_THRESHOLD_PERCENT}%.`
    );
  }

  for (const tier of config.cardTierRules) {
    if (!Number.isFinite(tier.initialAttempts) || tier.initialAttempts < 0 || tier.initialAttempts > 50) {
      errorsAr.push(`عدد محاولات فئة "${tier.label}" يجب أن يكون بين 0 و 50.`);
    }
  }

  if (config.oddsMode === 'UNIFIED') {
    if (
      !Number.isFinite(config.unifiedRatePercent) ||
      config.unifiedRatePercent < 0 ||
      config.unifiedRatePercent > 100
    ) {
      errorsAr.push('نسبة الاحتمال الموحد يجب أن تكون بين 0% و 100%.');
    }
    if (config.selectedPrizeTierIds.length === 0) {
      errorsAr.push('في الوضع الموحد يجب اختيار فئة جائزة واحدة على الأقل.');
    }
  }

  let totalWinProbability = 0;
  for (const rule of config.prizeOddsRules) {
    if (
      !Number.isFinite(rule.probabilityPercent) ||
      rule.probabilityPercent < 0 ||
      rule.probabilityPercent > 100
    ) {
      errorsAr.push(`احتمال جائزة "${rule.prizeProfile}" يجب أن يكون بين 0% و 100%.`);
      continue;
    }
    if (rule.enabled) {
      totalWinProbability += rule.probabilityPercent;
    }
  }

  totalWinProbability = Math.round(totalWinProbability * 100) / 100;
  if (totalWinProbability > 100) {
    errorsAr.push(
      `مجموع احتمالات الفوز المفعلة (${totalWinProbability}%) يتجاوز الحد الأقصى المسموح (100%).`
    );
  }

  const loseProbability = Math.max(
    0,
    Math.round((100 - Math.min(100, totalWinProbability)) * 100) / 100
  );

  return {
    valid: errorsAr.length === 0,
    totalWinProbability,
    loseProbability,
    errorsAr,
  };
}

export function matchCardTierBySessionUsage(params: {
  totalCardBytes: number;
  totalCardSeconds?: number;
  speedProfile?: string;
  cardTiers: CardTierAttemptsRule[];
  allowUnmatchedFallback?: boolean;
}): CardTierAttemptsRule | null {
  if (params.cardTiers.length === 0) return null;

  const totalSecs =
    typeof params.totalCardSeconds === 'number' && Number.isFinite(params.totalCardSeconds)
      ? Math.max(0, params.totalCardSeconds)
      : 0;

  const sizedPairs = params.cardTiers
    .map((tier) => ({ tier, bytes: resolveEffectiveTierBytes(tier) }))
    .filter((entry) => entry.bytes > 0);

  if (params.totalCardBytes > 0 && sizedPairs.length > 0) {
    let best: CardTierAttemptsRule | null = null;
    let bestDiff = Number.POSITIVE_INFINITY;
    let bestTimeDiff = Number.POSITIVE_INFINITY;
    for (const { tier, bytes } of sizedPairs) {
      const diff = Math.abs(bytes - params.totalCardBytes);
      const tierSecs = resolveEffectiveTierSeconds(tier);
      const timeDiff =
        totalSecs > 0 && tierSecs > 0
          ? Math.abs(tierSecs - totalSecs)
          : Number.POSITIVE_INFINITY;
      if (diff < bestDiff || (diff === bestDiff && timeDiff < bestTimeDiff)) {
        bestDiff = diff;
        bestTimeDiff = timeDiff;
        best = tier;
      }
    }
    if (best) return best;
  }

  const timedPairs = params.cardTiers
    .map((tier) => ({ tier, secs: resolveEffectiveTierSeconds(tier) }))
    .filter((entry) => entry.secs > 0);

  if (totalSecs > 0 && timedPairs.length > 0) {
    let best: CardTierAttemptsRule | null = null;
    let bestDiff = Number.POSITIVE_INFINITY;
    for (const { tier, secs } of timedPairs) {
      const diff = Math.abs(secs - totalSecs);
      if (diff < bestDiff) {
        bestDiff = diff;
        best = tier;
      }
    }
    if (best) return best;
  }

  const profileLower = (params.speedProfile || '').trim().toLowerCase();
  if (profileLower) {
    const profileMatch = params.cardTiers.find(
      (t) =>
        t.label.toLowerCase().includes(profileLower) ||
        t.priceLabel.toLowerCase().includes(profileLower)
    );
    if (profileMatch) return profileMatch;
  }

  return params.allowUnmatchedFallback === false ? null : (params.cardTiers[0] ?? null);
}

/**
 * Resolves the server outcome strictly on [0, 100) random percent against enabled prize probabilities.
 */
export function rollServerWheelOutcome(params: {
  prizeOddsRules: WheelPrizeOddsRule[];
  randomPercent0To100: number;
}): {
  isWinner: boolean;
  wonPrizeProfile: string | null;
} {
  const roll = Math.max(0, Math.min(99.9999, params.randomPercent0To100));
  const enabledRules = params.prizeOddsRules.filter(
    (r) => r.enabled && r.probabilityPercent > 0
  );

  let cumulative = 0;
  for (const rule of enabledRules) {
    cumulative += rule.probabilityPercent;
    if (roll < Math.min(100, cumulative)) {
      return {
        isWinner: true,
        wonPrizeProfile: rule.prizeProfile,
      };
    }
  }

  return {
    isWinner: false,
    wonPrizeProfile: null,
  };
}

export function createDefaultWheelGovernanceConfig(params: {
  packages: PackageItem[];
  prizes?: PrizeVoucherRecord[];
  usedVouchers?: UsedVoucherRecord[];
}): WheelGovernanceConfig {
  const cardTierRules = buildDynamicCardTiersFromPortal({
    packages: params.packages,
    usedVouchers: params.usedVouchers,
  });
  const prizeOddsRules = buildDynamicPrizeTiersFromPortal({
    prizes: params.prizes ?? [],
    packages: params.packages,
  });
  const firstEnabled = prizeOddsRules.find((r) => r.enabled) ?? prizeOddsRules[0];
  return {
    gameEnabled: true,
    revealThresholdPercent: DEFAULT_SCRATCH_REVEAL_THRESHOLD_PERCENT,
    cardTierRules,
    oddsMode: 'CUSTOM' as WheelOddsMode,
    unifiedRatePercent: firstEnabled?.probabilityPercent ?? 25,
    selectedPrizeTierIds: firstEnabled ? [firstEnabled.tierId] : [],
    prizeOddsRules,
    updatedByUid: '',
    updatedAtMillis: Date.now(),
  };
}

export interface WheelVoucherEligibilityResult {
  normalizedCode: string;
  verified: boolean;
  eligible: boolean;
  reasonAr: string;
}

function normalizeWheelVoucherToken(raw: string): string {
  return (raw || '')
    .replace(/\s+/g, '')
    .replace(/:/g, '0')
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .trim();
}

/**
 * Strictly validates that a voucher entered into the Luck Wheel is either:
 * 1) Currently connected through a verified live MikroTik 10.0.0.1 session, OR
 * 2) Previously recorded in verifiedUsedVouchers from a genuine router login.
 * Arbitrary/fake card numbers are NEVER marked eligible.
 */
export function verifyWheelVoucherEligibility(params: {
  candidateCode: string;
  activeLiveVoucher?: string;
  isActiveVoucherLive: boolean;
  verifiedUsedVouchers: ReadonlyArray<{ voucherCode: string }>;
  remainingAttempts: number;
}): WheelVoucherEligibilityResult {
  const clean = normalizeWheelVoucherToken(params.candidateCode);
  if (clean.length < 4 || !/^[0-9a-zA-Z_-]+$/.test(clean)) {
    return {
      normalizedCode: clean,
      verified: false,
      eligible: false,
      reasonAr: 'أدخل رقم كرت حقيقي مكوّن من 4 خانات على الأقل للتحقق منه.',
    };
  }

  const liveNorm = normalizeWheelVoucherToken(params.activeLiveVoucher ?? '');
  const matchesLiveSession =
    params.isActiveVoucherLive && liveNorm.length >= 4 && liveNorm === clean;
  const matchesUsedRecord = params.verifiedUsedVouchers.some(
    (v) => normalizeWheelVoucherToken(v.voucherCode) === clean
  );

  if (!matchesLiveSession && !matchesUsedRecord) {
    return {
      normalizedCode: clean,
      verified: false,
      eligible: false,
      reasonAr:
        'الكرت غير متصل ببوابة الشبكة الفعلية (10.0.0.1) ولم يتم توثيقه — لا تُقبل الكروت الوهمية.',
    };
  }

  const attempts = Math.max(0, Math.floor(params.remainingAttempts));
  if (attempts <= 0) {
    return {
      normalizedCode: clean,
      verified: true,
      eligible: false,
      reasonAr: `تم التحقق من الكرت ${clean} — نفذت المحاولات المتاحة حالياً.`,
    };
  }

  return {
    normalizedCode: clean,
    verified: true,
    eligible: true,
    reasonAr: `تم التحقق من الكرت ${clean} — لديك ${attempts} محاولات متاحة.`,
  };
}

