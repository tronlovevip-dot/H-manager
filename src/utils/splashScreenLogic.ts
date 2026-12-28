export const SPLASH_TOTAL_DURATION_MS = 8000;
export const SPLASH_EXIT_TRANSITION_MS = 480;
export const SPLASH_LOGO_SRC = './assets/aistudio/1797223381496_2fd1303b.webp';

export interface SplashFeatureHighlight {
  readonly id: string;
  readonly indexLabel: string;
  readonly titleAr: string;
  readonly descriptionAr: string;
}

export const SPLASH_BRAND_COPY = {
  eyebrowAr: 'منظومة الاتصال الذكي',
  headlineAr: 'شبكة نيترو',
  taglineAr: 'سرعة فائقة، تحكم ذكي بالرصيد، وتجربة اتصال متكاملة في تطبيق واحد',
  footerLabelAr: 'شبكة نيترو للاتصالات الذكية',
} as const;

export const SPLASH_APP_FEATURES: ReadonlyArray<SplashFeatureHighlight> = [
  {
    id: 'speed-control',
    indexLabel: '01',
    titleAr: 'اتصال فائق وسرعات مرنة',
    descriptionAr:
      'تسجيل دخول فوري بالكرت أو مسح QR مع اختيار السرعة الأنسب لاستخدامك في أي وقت.',
  },
  {
    id: 'usage-protection',
    indexLabel: '02',
    titleAr: 'حماية الرصيد ومراقبة التطبيقات',
    descriptionAr:
      'تتبع دقيق لاستهلاك كل تطبيق مع تنبيهات ذكية فورية قبل نفاد باقتك أو انتهاء الوقت.',
  },
  {
    id: 'rewards-support',
    indexLabel: '03',
    titleAr: 'جوائز نيترو ودعم مباشر',
    descriptionAr:
      'بطائق حظ حصرية، مكافآت أسبوعية للمشتركين، وتواصل مباشر مع الدعم الفني على مدار الساعة.',
  },
] as const;

/**
 * Returns the exact millisecond offset when the exit dissolve transition begins
 * so that total on-screen time equals `totalDurationMs` (8000ms by default).
 */
export function computeSplashExitTriggerMs(
  totalDurationMs: number = SPLASH_TOTAL_DURATION_MS,
  exitTransitionMs: number = SPLASH_EXIT_TRANSITION_MS
): number {
  const safeTotal = Math.max(800, Math.round(totalDurationMs));
  const safeExit = Math.min(safeTotal - 200, Math.max(150, Math.round(exitTransitionMs)));
  return safeTotal - safeExit;
}

/**
 * Computes evenly paced millisecond offsets for stepping through feature highlights (1 -> 2)
 * across the active splash window.
 */
export function computeSplashFeatureStepDelaysMs(
  totalDurationMs: number = SPLASH_TOTAL_DURATION_MS
): readonly [number, number] {
  const startWindow = 850;
  const endWindow = Math.max(startWindow + 600, Math.round(totalDurationMs) - 550);
  const span = endWindow - startWindow;
  const step1 = Math.round(startWindow + span / 3);
  const step2 = Math.round(startWindow + (span * 2) / 3);
  return [step1, step2] as const;
}

/**
 * Resolves which feature highlight (0..2) is currently accented during the 8-second sequence.
 */
export function resolveSplashActiveFeatureIndex(
  elapsedMs: number,
  totalDurationMs: number = SPLASH_TOTAL_DURATION_MS
): number {
  const featureCount = SPLASH_APP_FEATURES.length;
  if (featureCount <= 1) return 0;
  const clamped = Math.max(0, elapsedMs);
  const startWindow = 850;
  const endWindow = Math.max(startWindow + 600, totalDurationMs - 550);
  if (clamped <= startWindow) return 0;
  if (clamped >= endWindow) return featureCount - 1;
  const ratio = (clamped - startWindow) / (endWindow - startWindow);
  return Math.min(featureCount - 1, Math.floor(ratio * featureCount));
}

export interface SplashEligibilityInput {
  search?: string;
  isAndroidGoogleOAuthHandoff?: boolean;
  hasPasswordResetCode?: boolean;
  hasEmailVerificationCode?: boolean;
}

/**
 * Determines whether the 4-second launch splash screen should display on boot.
 * Never blocks OAuth handoff, password reset/email verification links, or explicit ?autostart=1 / ?skipSplash=1 flags.
 */
export function shouldShowSplashScreen(input: SplashEligibilityInput): boolean {
  if (input.isAndroidGoogleOAuthHandoff) return false;
  if (input.hasPasswordResetCode) return false;
  if (input.hasEmailVerificationCode) return false;
  if (input.search) {
    try {
      const params = new URLSearchParams(input.search);
      if (params.get('autostart') === '1' || params.get('skipSplash') === '1') {
        return false;
      }
    } catch {
      // Ignore malformed query strings and display splash normally
    }
  }
  return true;
}
