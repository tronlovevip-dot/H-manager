import { normalizeCardInput } from './hotspotLogic';

export type VoucherHudGlowState = 'error' | 'valid' | 'typing' | 'focused' | 'idle';

export interface VoucherGlowParams {
  valueLength: number;
  isFocused: boolean;
  isValid: boolean;
  showError: boolean;
}

/**
 * Computes the visual neon glow state of the HUD voucher input chassis
 * so focus, typing, valid code readiness, and validation error map predictably.
 */
export function getVoucherHudGlowState({
  valueLength,
  isFocused,
  isValid,
  showError,
}: VoucherGlowParams): VoucherHudGlowState {
  if (showError) return 'error';
  if (valueLength > 0 && isValid) return 'valid';
  if (valueLength > 0) return 'typing';
  if (isFocused) return 'focused';
  return 'idle';
}

export interface SegmentedVoucherSlot {
  index: number;
  char: string;
  isFilled: boolean;
  isCursor: boolean;
  isPulsing: boolean;
}

/**
 * Builds the segmented digital slot descriptors for the Tactical HUD Keypad display.
 * Dynamically adapts between minSlots (default 8) and maxSlots (default 12).
 */
export function buildSegmentedVoucherSlots(
  value: string,
  minSlots = 8,
  maxSlots = 12,
  lastPulsedIndex: number | null = null
): SegmentedVoucherSlot[] {
  const clean = value.slice(0, maxSlots);
  const slotCount = Math.max(minSlots, Math.min(maxSlots, Math.max(minSlots, clean.length)));
  const cursorIndex = clean.length < slotCount ? clean.length : slotCount - 1;

  return Array.from({ length: slotCount }, (_, idx) => {
    const char = clean[idx] ?? '';
    const isFilled = char.length > 0;
    return {
      index: idx,
      char,
      isFilled,
      isCursor: idx === cursorIndex && !isFilled,
      isPulsing: lastPulsedIndex !== null && idx === lastPulsedIndex && isFilled,
    };
  });
}

export type TacticalKeypadAction =
  | { type: 'digit'; digit: string }
  | { type: 'backspace' }
  | { type: 'clear' }
  | { type: 'paste'; text: string };

export interface TacticalKeypadResult {
  nextValue: string;
  pulsedIndex: number | null;
}

/**
 * Pure reducer for Tactical HUD Keypad actions (0-9 digit press, backspace, clear, clipboard paste).
 */
export function applyTacticalKeypadAction(
  currentValue: string,
  action: TacticalKeypadAction,
  maxLength = 12
): TacticalKeypadResult {
  const normalizedCurrent = normalizeCardInput(currentValue, {
    removeWhiteSpaces: true,
    toArabicNumbers: true,
  }).slice(0, maxLength);

  if (action.type === 'clear') {
    return { nextValue: '', pulsedIndex: null };
  }

  if (action.type === 'backspace') {
    if (normalizedCurrent.length === 0) {
      return { nextValue: '', pulsedIndex: null };
    }
    const nextValue = normalizedCurrent.slice(0, -1);
    return {
      nextValue,
      pulsedIndex: nextValue.length > 0 ? nextValue.length - 1 : null,
    };
  }

  if (action.type === 'digit') {
    const cleanDigit = normalizeCardInput(action.digit, {
      removeWhiteSpaces: true,
      toArabicNumbers: true,
    }).replace(/[^A-Za-z0-9]/g, '');

    if (!cleanDigit || normalizedCurrent.length >= maxLength) {
      return {
        nextValue: normalizedCurrent,
        pulsedIndex: normalizedCurrent.length > 0 ? normalizedCurrent.length - 1 : null,
      };
    }

    const nextValue = (normalizedCurrent + cleanDigit[0]).slice(0, maxLength);
    return {
      nextValue,
      pulsedIndex: nextValue.length - 1,
    };
  }

  if (action.type === 'paste') {
    const cleanedPaste = normalizeCardInput(action.text, {
      removeWhiteSpaces: true,
      toArabicNumbers: true,
    })
      .replace(/[^A-Za-z0-9]/g, '')
      .slice(0, maxLength);

    if (!cleanedPaste) {
      return { nextValue: normalizedCurrent, pulsedIndex: null };
    }
    return {
      nextValue: cleanedPaste,
      pulsedIndex: cleanedPaste.length - 1,
    };
  }

  return { nextValue: normalizedCurrent, pulsedIndex: null };
}

export type NitroIgnitionMode = 'standby' | 'charging' | 'armed' | 'igniting' | 'fault';

export interface NitroIgnitionStatus {
  mode: NitroIgnitionMode;
  isReady: boolean;
  chargePercent: number;
  codeEn: 'STANDBY' | 'CHARGING' | 'IGNITION READY' | 'ENGAGING 5G' | 'AUTH FAULT';
  labelAr: string;
  subLabelAr: string;
}

/**
 * Computes the reactive visual state for the Nitro Ignition Trigger login button.
 */
export function getNitroIgnitionState(params: {
  valueLength: number;
  isValid: boolean;
  isConnecting: boolean;
  showError: boolean;
  targetLength?: number;
}): NitroIgnitionStatus {
  const target = Math.max(4, params.targetLength ?? 8);

  if (params.isConnecting) {
    return {
      mode: 'igniting',
      isReady: true,
      chargePercent: 100,
      codeEn: 'ENGAGING 5G',
      labelAr: 'جاري الإشعال',
      subLabelAr: 'تفعيل النواة...',
    };
  }

  if (params.showError) {
    return {
      mode: 'fault',
      isReady: false,
      chargePercent: Math.min(90, Math.round((params.valueLength / target) * 100)),
      codeEn: 'AUTH FAULT',
      labelAr: 'تسجيل الدخول',
      subLabelAr: 'تحقق من الكرت',
    };
  }

  if (params.valueLength > 0 && params.isValid) {
    const charge = Math.min(100, Math.max(75, Math.round((params.valueLength / target) * 100)));
    return {
      mode: 'armed',
      isReady: true,
      chargePercent: charge,
      codeEn: 'IGNITION READY',
      labelAr: 'تسجيل الدخول',
      subLabelAr: 'اضغط للتشغيل',
    };
  }

  if (params.valueLength > 0) {
    return {
      mode: 'charging',
      isReady: false,
      chargePercent: Math.min(65, Math.max(15, Math.round((params.valueLength / target) * 100))),
      codeEn: 'CHARGING',
      labelAr: 'تسجيل الدخول',
      subLabelAr: 'أكمل الرقم...',
    };
  }

  return {
    mode: 'standby',
    isReady: false,
    chargePercent: 0,
    codeEn: 'STANDBY',
    labelAr: 'تسجيل الدخول',
    subLabelAr: 'بانتظار الكرت',
  };
}

export type HudToastSeverity = 'critical' | 'warning' | 'info' | 'success';
export type HudToastCategory =
  | 'QUOTA_EXHAUSTED'
  | 'QUOTA_LOW'
  | 'TIME_EXPIRING'
  | 'TIME_EXPIRED'
  | 'SYSTEM_NOTICE';

export interface HudToastItem {
  id: string;
  category: HudToastCategory;
  severity: HudToastSeverity;
  titleAr: string;
  messageAr: string;
  badgeEn: string;
  metricBadge?: string;
  actionLabelAr?: string;
  createdAtMillis: number;
}

/**
 * Evaluates live session telemetry for quota depletion or session time expiration
 * and returns any newly triggered Neon HUD Toast alerts without duplicating already-fired keys.
 */
export function evaluateSessionToastThresholds(params: {
  remainBytes: number;
  totalBytes: number;
  remainSeconds: number;
  voucherCode: string;
  triggeredKeys: string[];
  nowMillis?: number;
  quotaWarningPercent?: number;
  timeWarningMinutes?: number;
  quotaAlertEnabled?: boolean;
  timeAlertEnabled?: boolean;
  hasTimeLimit?: boolean;
}): {
  newToasts: HudToastItem[];
  nextTriggeredKeys: string[];
} {
  const now = params.nowMillis ?? Date.now();
  const seen = new Set(params.triggeredKeys);
  const newToasts: HudToastItem[] = [];
  const code = params.voucherCode || 'ACTIVE';

  const hasDataQuota = params.totalBytes > 0;
  const safeTotal = Math.max(1, params.totalBytes);
  const remainPct = Math.max(
    0,
    Math.min(100, Math.round((Math.max(0, params.remainBytes) / safeTotal) * 100))
  );
  const targetQuotaPct = Math.max(
    5,
    Math.min(80, Math.round(params.quotaWarningPercent ?? 20))
  );
  const targetTimeMins = Math.max(
    1,
    Math.min(180, Math.round(params.timeWarningMinutes ?? 15))
  );
  const quotaAlertEnabled = params.quotaAlertEnabled !== false;
  const timeAlertEnabled = params.timeAlertEnabled !== false;
  const hasTimeLimit = params.hasTimeLimit !== false;

  // 1. Quota completely exhausted (only when the voucher reports a finite data quota)
  const quotaExhaustedKey = `${code}:QUOTA_EXHAUSTED`;
  if (
    hasDataQuota &&
    quotaAlertEnabled &&
    params.remainBytes <= 0 &&
    !seen.has(quotaExhaustedKey)
  ) {
    seen.add(quotaExhaustedKey);
    newToasts.push({
      id: `toast-quota-exhausted-${now}`,
      category: 'QUOTA_EXHAUSTED',
      severity: 'critical',
      titleAr: 'انتهى رصيد الكرت بالكامل',
      messageAr: `تم استهلاك كامل باقة البيانات للكرت (${code}). يرجى تفعيل كرت جديد من الخزنة أو إدخال رقم كرت آخر.`,
      badgeEn: 'QUOTA 0 MB · EXHAUSTED',
      metricBadge: '0 MB متبقي',
      actionLabelAr: 'فتح خزنة الكروت',
      createdAtMillis: now,
    });
  } else if (hasDataQuota && quotaAlertEnabled) {
    // 2. Quota critical low (<= customized remaining %)
    const quotaLowKey = `${code}:QUOTA_LOW:${targetQuotaPct}`;
    if (
      params.remainBytes > 0 &&
      remainPct <= targetQuotaPct &&
      !seen.has(quotaLowKey)
    ) {
      seen.add(quotaLowKey);
      const remainMb = Math.max(1, Math.round(params.remainBytes / (1024 * 1024)));
      newToasts.push({
        id: `toast-quota-low-${now}`,
        category: 'QUOTA_LOW',
        severity: 'warning',
        titleAr: `تنبيه: المتبقي من الكرت وصل إلى ${remainPct}%`,
        messageAr: `تبقى ${remainMb} MB فقط (${remainPct}%) وهو أقل من حد التنبيه المحدد (${targetQuotaPct}%). يوصى بمراقبة التطبيقات من تبويب الاستهلاك.`,
        badgeEn: `QUOTA <= ${targetQuotaPct}%`,
        metricBadge: `متبقي ${remainMb} MB (${remainPct}%)`,
        actionLabelAr: 'الاستهلاك',
        createdAtMillis: now,
      });
    }
  }

  // 3. Session time completely expired (only when the voucher has a finite time limit)
  const timeExpiredKey = `${code}:TIME_EXPIRED`;
  if (
    hasTimeLimit &&
    timeAlertEnabled &&
    params.remainSeconds <= 0 &&
    !seen.has(timeExpiredKey)
  ) {
    seen.add(timeExpiredKey);
    newToasts.push({
      id: `toast-time-expired-${now}`,
      category: 'TIME_EXPIRED',
      severity: 'critical',
      titleAr: 'انتهى وقت الجلسة',
      messageAr: `انتهت الصلاحية الزمنية للكرت (${code}). أعد تسجيل الدخول بكرت فعال لاستمرار الاتصال.`,
      badgeEn: 'SESSION EXPIRED',
      metricBadge: '00:00 متبقي',
      actionLabelAr: 'تسجيل كرت جديد',
      createdAtMillis: now,
    });
  } else if (hasTimeLimit && timeAlertEnabled) {
    // 4. Session time expiring soon (<= customizable minutes)
    const timeExpiringKey = `${code}:TIME_EXPIRING:${targetTimeMins}`;
    if (
      params.remainSeconds > 0 &&
      params.remainSeconds <= targetTimeMins * 60 &&
      !seen.has(timeExpiringKey)
    ) {
      seen.add(timeExpiringKey);
      const minsLeft = Math.max(1, Math.ceil(params.remainSeconds / 60));
      newToasts.push({
        id: `toast-time-expiring-${now}`,
        category: 'TIME_EXPIRING',
        severity: 'warning',
        titleAr: 'تنبيه: قرب انتهاء وقت الجلسة',
        messageAr: `تبقى حوالي ${minsLeft} دقيقة على انتهاء صلاحية جلسة الاتصال الحالية. جهّز كرتاً احتياطياً لتجنب الانقطاع.`,
        badgeEn: 'TIME EXPIRING SOON',
        metricBadge: `متبقي ${minsLeft} د`,
        actionLabelAr: 'الاستهلاك',
        createdAtMillis: now,
      });
    }
  }

  return {
    newToasts,
    nextTriggeredKeys: Array.from(seen),
  };
}

export interface DataSaverHudStatus {
  isArmed: boolean;
  stateLabelAr: string;
  statusCodeEn: 'SHIELD ARMED' | 'STANDBY';
  summaryAr: string;
}

/**
 * Computes Arabic & HUD status labels for the Google Updates Blocker module.
 */
export function getDataSaverHudStatus(enabled: boolean): DataSaverHudStatus {
  if (enabled) {
    return {
      isArmed: true,
      stateLabelAr: 'مُفعّل',
      statusCodeEn: 'SHIELD ARMED',
      summaryAr: 'حظر تحديثات جوجل التلقائية نشط لحماية رصيد الكرت',
    };
  }
  return {
    isArmed: false,
    stateLabelAr: 'غير مُفعّل',
    statusCodeEn: 'STANDBY',
    summaryAr: 'منع استهلاك الرصيد في تحديثات المتجر والنظام بالخلفية',
  };
}

export type SpeedShiftDirection = 'acceleration' | 'deceleration' | 'neutral';
export type SpeedVibrationTier = 'light' | 'medium' | 'heavy' | 'nitro';

export interface SpeedShiftVibrationProfile {
  direction: SpeedShiftDirection;
  tier: SpeedVibrationTier;
  intensityScore: number; // 0..100
  amplitudePx: number;
  rotationDeg: number;
  durationMs: number;
  keyframesX: number[];
  keyframesY: number[];
  keyframesRotate: number[];
  keyframesScale: number[];
  statusBadgeAr: string;
}

/**
 * Computes the dynamic dashboard vibration/shake animation profile when switching speeds.
 * Scales vibration intensity, amplitude, frequency, and scale surge/compression based on
 * the target speed level and whether the user is accelerating (upshift) or decelerating (downshift).
 */
export function computeSpeedShiftVibration(params: {
  prevLevelPercent: number;
  nextLevelPercent: number;
}): SpeedShiftVibrationProfile {
  const prev = Math.max(0, Math.min(100, params.prevLevelPercent));
  const next = Math.max(0, Math.min(100, params.nextLevelPercent));
  const delta = next - prev;
  const absDelta = Math.abs(delta);

  const direction: SpeedShiftDirection =
    delta > 0 ? 'acceleration' : delta < 0 ? 'deceleration' : 'neutral';

  // Combine target speed level (65% weight) and shift jump magnitude (35% weight)
  const rawScore =
    direction === 'acceleration'
      ? Math.round(next * 0.68 + absDelta * 0.42)
      : direction === 'deceleration'
      ? Math.round(absDelta * 0.65 + next * 0.35)
      : Math.round(next * 0.4);
  const intensityScore = Math.max(12, Math.min(100, rawScore));

  let tier: SpeedVibrationTier = 'light';
  if (next >= 95 && direction === 'acceleration') {
    tier = 'nitro';
  } else if (intensityScore >= 68 || next >= 80 || absDelta >= 42) {
    tier = 'heavy';
  } else if (intensityScore >= 42 || next >= 50 || absDelta >= 20) {
    tier = 'medium';
  } else {
    tier = 'light';
  }

  const amplitudeMap: Record<SpeedVibrationTier, number> = {
    light: 2.0,
    medium: 3.8,
    heavy: 6.2,
    nitro: 9.0,
  };
  const rotationMap: Record<SpeedVibrationTier, number> = {
    light: 0.45,
    medium: 0.9,
    heavy: 1.45,
    nitro: 2.2,
  };
  const durationMap: Record<SpeedVibrationTier, number> = {
    light: 320,
    medium: 420,
    heavy: 520,
    nitro: 640,
  };

  const amp = amplitudeMap[tier];
  const rot = rotationMap[tier];
  const durationMs = durationMap[tier];

  if (direction === 'deceleration') {
    // Downshift / Engine-Braking Deceleration Shudder (damped compression settle)
    return {
      direction,
      tier,
      intensityScore,
      amplitudePx: amp,
      rotationDeg: rot,
      durationMs,
      keyframesX: [0, -amp * 0.85, amp * 0.65, -amp * 0.4, amp * 0.2, 0],
      keyframesY: [0, amp * 0.75, -amp * 0.35, amp * 0.2, 0, 0],
      keyframesRotate: [0, -rot * 0.8, rot * 0.55, -rot * 0.25, 0, 0],
      keyframesScale: [1, 0.968, 0.985, 1.006, 0.998, 1],
      statusBadgeAr:
        tier === 'heavy'
          ? 'تباطؤ عالي · كبح المحرك'
          : 'تباطؤ سلس · خفض السرعة',
    };
  }

  // Acceleration / Nitro Launch Surge (high-energy RPM torque vibration + forward kick)
  const scalePeak =
    tier === 'nitro'
      ? 1.046
      : tier === 'heavy'
      ? 1.032
      : tier === 'medium'
      ? 1.022
      : 1.012;

  return {
    direction,
    tier,
    intensityScore,
    amplitudePx: amp,
    rotationDeg: rot,
    durationMs,
    keyframesX: [
      0,
      amp,
      -amp * 0.92,
      amp * 0.78,
      -amp * 0.58,
      amp * 0.35,
      -amp * 0.16,
      0,
    ],
    keyframesY: [
      0,
      -amp * 0.7,
      amp * 0.55,
      -amp * 0.45,
      amp * 0.28,
      -amp * 0.14,
      0,
      0,
    ],
    keyframesRotate: [
      0,
      rot,
      -rot * 0.88,
      rot * 0.68,
      -rot * 0.45,
      rot * 0.22,
      0,
      0,
    ],
    keyframesScale: [1, scalePeak, 0.988, 1.018, 0.996, 1.006, 1, 1],
    statusBadgeAr:
      tier === 'nitro'
        ? 'انطلاقة نيترو قصوى · MAX RPM'
        : tier === 'heavy'
        ? 'انطلاقة رياضية عالية · SPORT BOOST'
        : tier === 'medium'
        ? 'تسارع متوسط · DRIVE BOOST'
        : 'انطلاقة هادئة · ECO SHIFT',
  };
}

