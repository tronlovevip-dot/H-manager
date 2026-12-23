import type {
  DeviceRegistryRecord,
  PrizePoolCategory,
  PrizeVoucherRecord,
  WelcomePrizePoolRecord,
} from '../types/nitroFeatures';

export const DEFAULT_GAME_PRIZE_PROFILE = 'نيترو هدية 1 جيجا · 4M';
export const DEFAULT_WELCOME_PRIZE_PROFILE = 'هدية ترحيب مستخدم جديد · نيترو';
export const DEFAULT_PREDICTION_PRIZE_PROFILE = 'جائزة توقعات المباريات · نيترو';

export function normalizePrizeCategory(
  raw?: string | null
): PrizePoolCategory {
  const upper = raw?.trim().toUpperCase();
  if (upper === 'NEW_USER_WELCOME') return 'NEW_USER_WELCOME';
  if (upper === 'PREDICTION_PRIZE') return 'PREDICTION_PRIZE';
  return 'GAME_PRIZE';
}

export function prizeCategoryArabicLabel(
  category?: PrizePoolCategory | string | null
): string {
  const normalized = normalizePrizeCategory(category);
  if (normalized === 'NEW_USER_WELCOME') return 'جوائز المستخدمين الجدد';
  if (normalized === 'PREDICTION_PRIZE') return 'جوائز التوقعات';
  return 'جوائز اللعبة';
}

export function defaultProfileForPrizeCategory(
  category: PrizePoolCategory
): string {
  if (category === 'NEW_USER_WELCOME') return DEFAULT_WELCOME_PRIZE_PROFILE;
  if (category === 'PREDICTION_PRIZE') return DEFAULT_PREDICTION_PRIZE_PROFILE;
  return DEFAULT_GAME_PRIZE_PROFILE;
}

export function filterPrizesByCategory(
  prizes: ReadonlyArray<PrizeVoucherRecord>,
  categoryFilter: PrizePoolCategory | 'ALL'
): PrizeVoucherRecord[] {
  if (categoryFilter === 'ALL') return [...prizes];
  return prizes.filter(
    (p) => normalizePrizeCategory(p.prizeCategory) === categoryFilter
  );
}

export function countAvailableByPrizeCategory(
  prizes: ReadonlyArray<PrizeVoucherRecord>
): {
  gameAvailable: number;
  welcomeAvailable: number;
  predictionAvailable: number;
  totalAvailable: number;
} {
  let gameAvailable = 0;
  let welcomeAvailable = 0;
  let predictionAvailable = 0;
  for (const p of prizes) {
    if (p.status !== 'AVAILABLE') continue;
    const cat = normalizePrizeCategory(p.prizeCategory);
    if (cat === 'NEW_USER_WELCOME') {
      welcomeAvailable += 1;
    } else if (cat === 'PREDICTION_PRIZE') {
      predictionAvailable += 1;
    } else {
      gameAvailable += 1;
    }
  }
  return {
    gameAvailable,
    welcomeAvailable,
    predictionAvailable,
    totalAvailable: gameAvailable + welcomeAvailable + predictionAvailable,
  };
}

export interface DeviceRegistrationGateResult {
  allowed: boolean;
  isMultiAccount: boolean;
  eligibleForWelcomeGift: boolean;
  reasonAr: string | null;
}

/**
 * Evaluates whether a device fingerprint may register a new account.
 * - No prior record: allowed, not multi-account, eligible for welcome gift.
 * - Active record bound to another UID: blocked as multi-account abuse.
 * - Released record (previous account permanently deleted by Admin):
 *   explicitly ALLOWED and NOT flagged as multi-account; welcome gift eligibility
 *   still prevents duplicate welcome-gift farming on the same device.
 */
export function evaluateDeviceRegistrationGate(
  registry: DeviceRegistryRecord | null,
  incomingUid?: string | null
): DeviceRegistrationGateResult {
  if (!registry) {
    return {
      allowed: true,
      isMultiAccount: false,
      eligibleForWelcomeGift: true,
      reasonAr: null,
    };
  }

  const activeUid = registry.activeUid?.trim() || null;
  const targetUid = incomingUid?.trim() || null;

  if (
    registry.status === 'ACTIVE' &&
    activeUid &&
    (!targetUid || activeUid !== targetUid)
  ) {
    return {
      allowed: false,
      isMultiAccount: true,
      eligibleForWelcomeGift: false,
      reasonAr:
        'يوجد حساب نشط مسجل مسبقاً على هذا الجهاز. لا يُسمح بإنشاء حسابات متعددة من نفس الجهاز منعاً للتحايل.',
    };
  }

  return {
    allowed: true,
    isMultiAccount: false,
    eligibleForWelcomeGift: !registry.welcomeGiftClaimed,
    reasonAr: null,
  };
}

/**
 * Releases the active account lock on a device when its owning customer is
 * permanently deleted, so future re-registration from this device is permitted
 * and NOT flagged as multi-account.
 */
export function buildReleasedDeviceRegistryPatch(
  existing: DeviceRegistryRecord,
  deletedUid: string,
  nowMillis: number = Date.now()
): DeviceRegistryRecord {
  const cleanDeletedUid = deletedUid.trim();
  if (!cleanDeletedUid || existing.activeUid !== cleanDeletedUid) {
    return existing;
  }
  return {
    ...existing,
    activeUid: null,
    status: 'RELEASED',
    lastDeletedUid: cleanDeletedUid,
    updatedAtMillis: nowMillis,
  };
}

export function selectNextAvailableWelcomePrize(
  pool: ReadonlyArray<WelcomePrizePoolRecord>
): WelcomePrizePoolRecord | null {
  const available = pool
    .filter((item) => item.status === 'AVAILABLE' && item.code.trim().length > 0)
    .sort(
      (a, b) =>
        a.createdAtMillis - b.createdAtMillis || a.id.localeCompare(b.id)
    );
  return available[0] ?? null;
}

export function buildWelcomeSupportMessageText(params: {
  fullName: string;
  prizeCode: string | null;
  prizeProfile?: string;
}): string {
  const safeName = params.fullName.trim() || 'مشترك نيترو';
  const cleanCode = params.prizeCode?.trim() || '';
  if (cleanCode) {
    const profileLine = params.prizeProfile?.trim()
      ? `\nالباقة: ${params.prizeProfile.trim()}`
      : '';
    return `مرحباً ${safeName} في شبكة NITRO 5G-NET!\nبمناسبة تسجيل حسابك الجديد، هذه هديتك الترحيبية التلقائية:${profileLine}\nكود الجائزة: ${cleanCode}\nنتمنى لك تجربة اتصال سريعة وممتعة.`;
  }
  return `مرحباً ${safeName} في شبكة NITRO 5G-NET!\nتم تفعيل حسابك الجديد بنجاح ويسعدنا انضمامك إلينا. يمكنك التواصل معنا هنا في أي وقت لأي استفسار أو دعم فني.`;
}
