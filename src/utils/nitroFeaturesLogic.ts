import type {
  DailyUsagePoint,
  LuckGameType,
  UsagePeriodFilter,
  VaultVoucherStatus,
  WheelSliceSpec,
} from '../types/nitroFeatures';
import { normalizeCardInput } from './hotspotLogic';

export interface AuthFieldValidation {
  valid: boolean;
  normalized: string;
  error: string | null;
}

const YEMEN_MOBILE_REGEX = /^77\d{7}$/;
const EMAIL_REGEX = /^[A-Za-z0-9+_.-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

export function toAsciiDigits(raw: string): string {
  let out = '';
  for (const ch of raw) {
    const code = ch.charCodeAt(0);
    if (code >= 0x0660 && code <= 0x0669) {
      out += String.fromCharCode(48 + (code - 0x0660));
    } else if (code >= 0x06f0 && code <= 0x06f9) {
      out += String.fromCharCode(48 + (code - 0x06f0));
    } else {
      out += ch;
    }
  }
  return out;
}

export function normalizeYemenMobile(raw: string): string {
  const digitsOnly = toAsciiDigits(raw).trim().replace(/\D/g, '');
  if (digitsOnly.startsWith('00967')) return digitsOnly.slice(5);
  if (digitsOnly.startsWith('967')) return digitsOnly.slice(3);
  return digitsOnly;
}

export function validateYemenMobile(raw: string): AuthFieldValidation {
  const normalized = normalizeYemenMobile(raw);
  if (!normalized) {
    return {
      valid: false,
      normalized,
      error: 'يرجى إدخال رقم هاتف يمن موبايل',
    };
  }
  if (!normalized.startsWith('77')) {
    return {
      valid: false,
      normalized,
      error: 'يُسمح فقط بأرقام يمن موبايل التي تبدأ بـ 77 (مثال: 771234567)',
    };
  }
  if (!YEMEN_MOBILE_REGEX.test(normalized)) {
    return {
      valid: false,
      normalized,
      error: 'رقم يمن موبايل يجب أن يتكون من 9 أرقام بالضبط يبدأ بـ 77',
    };
  }
  return { valid: true, normalized, error: null };
}

export function validateFullName(raw: string): AuthFieldValidation {
  const normalized = raw.trim().replace(/\s+/g, ' ');
  if (!normalized) {
    return { valid: false, normalized, error: 'يرجى إدخال الاسم الكامل' };
  }
  if (normalized.length < 2) {
    return {
      valid: false,
      normalized,
      error: 'الاسم الكامل قصير جداً، أدخل حرفين على الأقل',
    };
  }
  if (normalized.length > 120) {
    return {
      valid: false,
      normalized,
      error: 'الاسم الكامل يجب ألا يتجاوز 120 حرفاً',
    };
  }
  return { valid: true, normalized, error: null };
}

export function validateEmail(raw: string): AuthFieldValidation {
  const safeRaw = typeof raw === 'string' ? raw : '';
  const normalized = safeRaw.trim().toLowerCase();
  if (!normalized) {
    return { valid: false, normalized, error: 'يرجى إدخال البريد الإلكتروني' };
  }
  if (normalized.length > 200 || !EMAIL_REGEX.test(normalized)) {
    return {
      valid: false,
      normalized,
      error: 'صيغة البريد الإلكتروني غير صحيحة',
    };
  }
  return { valid: true, normalized, error: null };
}

export function validatePassword(raw: string): AuthFieldValidation {
  const normalized = typeof raw === 'string' ? raw.trim() : '';
  if (!normalized) {
    return { valid: false, normalized, error: 'يرجى إدخال كلمة المرور' };
  }
  if (normalized.length < 6) {
    return {
      valid: false,
      normalized,
      error: 'كلمة المرور يجب أن لا تقل عن 6 أحرف أو أرقام',
    };
  }
  return { valid: true, normalized, error: null };
}

export function isWinGiftVoucher(code: string): boolean {
  const clean = code.trim().toUpperCase();
  return clean.startsWith('WIN') && clean.length >= 4 && /^[0-9A-Z_-]+$/.test(clean);
}

export function sanitizeVoucherDocId(code: string): string {
  const normalized = normalizeCardInput(code, {
    removeWhiteSpaces: true,
    toArabicNumbers: true,
  }).replace(/[^a-zA-Z0-9_-]/g, '_');
  return normalized.slice(0, 64) || `voucher_${Date.now()}`;
}

export function cycleVoucherStatus(current: VaultVoucherStatus): VaultVoucherStatus {
  if (current === 'ACTIVE') return 'SAVED';
  if (current === 'SAVED') return 'EXHAUSTED';
  return 'ACTIVE';
}

export function voucherStatusArabicLabel(status: VaultVoucherStatus): string {
  if (status === 'ACTIVE') return 'نشط';
  if (status === 'SAVED') return 'محفوظ';
  return 'منتهي';
}

export function formatDateYmd(dateMs: number = Date.now()): string {
  const d = new Date(dateMs);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function dateYmdDaysAgo(daysAgo: number, nowMs: number = Date.now()): string {
  const safeDays = Math.max(0, Math.floor(daysAgo));
  const target = new Date(nowMs);
  target.setDate(target.getDate() - safeDays);
  return formatDateYmd(target.getTime());
}

export function filterUsageRecordsByPeriod(
  records: DailyUsagePoint[],
  period: UsagePeriodFilter,
  nowMs: number = Date.now()
): DailyUsagePoint[] {
  const days = period === 'daily' ? 1 : period === 'weekly' ? 7 : 30;
  const minDate = dateYmdDaysAgo(days - 1, nowMs);
  const maxDate = formatDateYmd(nowMs);
  return records
    .filter((item) => item.date >= minDate && item.date <= maxDate)
    .sort((a, b) => a.date.localeCompare(b.date));
}

export function formatCompactArabicDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  if (safe === 0) return '0 ثانية';
  const days = Math.floor(safe / 86400);
  const hours = Math.floor((safe % 86400) / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const parts: string[] = [];
  if (days > 0) parts.push(`${days} يوم`);
  if (hours > 0) parts.push(`${hours} ساعة`);
  if (mins > 0) parts.push(`${mins} دقيقة`);
  if (secs > 0 && days === 0 && hours === 0) parts.push(`${secs} ثانية`);
  return parts.join(' ');
}

export const WHEEL_SLICES: WheelSliceSpec[] = [
  { index: 0, label: 'كرت مجاني', isWinSlice: true },
  { index: 1, label: 'حظ أوفر', isWinSlice: false },
  { index: 2, label: 'باقة هدية', isWinSlice: true },
  { index: 3, label: 'حاول مجدداً', isWinSlice: false },
  { index: 4, label: 'جائزة نيترو', isWinSlice: true },
  { index: 5, label: 'قريباً جداً', isWinSlice: false },
  { index: 6, label: 'كرت WIN', isWinSlice: true },
  { index: 7, label: 'لا تيأس', isWinSlice: false },
];

export function computeWheelTargetAngle(
  currentAngleDeg: number,
  isWinner: boolean,
  extraSpins = 6,
  seed = 0
): number {
  const candidates = WHEEL_SLICES.filter((s) => s.isWinSlice === isWinner);
  const chosen = candidates[Math.abs(seed) % candidates.length];
  const sweep = 360 / WHEEL_SLICES.length;
  const desiredMod = (((360 - (chosen.index + 0.5) * sweep) % 360) + 360) % 360;
  const currentMod = ((currentAngleDeg % 360) + 360) % 360;
  let delta = desiredMod - currentMod;
  if (delta <= 0) delta += 360;
  return currentAngleDeg + Math.max(3, extraSpins) * 360 + delta;
}

export function pickWheelLandingSliceIndex(targetAngleDeg: number): number {
  const sweep = 360 / WHEEL_SLICES.length;
  const normalized =
    (((360 - (((targetAngleDeg % 360) + 360) % 360)) % 360) + 360) % 360;
  return Math.max(
    0,
    Math.min(WHEEL_SLICES.length - 1, Math.floor(normalized / sweep))
  );
}

export function generateGiftVoucherCode(seedNum: number): string {
  const num = String(100000 + (Math.abs(seedNum) % 899999));
  return `WIN${num}`;
}

export function gameTypeArabicLabel(
  gameType: LuckGameType | 'MATCH_PREDICTIONS'
): string {
  if (gameType === 'MATCH_PREDICTIONS') return 'توقعات المباريات';
  if (gameType === 'NITRO_CARDS') return 'بطائق نيترو';
  return gameType === 'WHEEL' ? 'سجل سابق (عجلة الحظ)' : 'بطائق نيترو';
}

export interface WheelSpinKinematics {
  easedProgress: number;
  currentAngleDeg: number;
  velocityFactor: number;
  pointerDeflectionDeg: number;
  settledGlow: number;
  activeSliceIndex: number;
}

/**
 * Pure kinematics calculator for the Neon HUD Luck Wheel rotation and smooth deceleration.
 * Preserves the exact target angle determined by computeWheelTargetAngle while providing
 * smooth quintic-cubic deceleration, dynamic rim glow velocity, and pointer tick deflection.
 */
export function computeWheelSpinKinematics(params: {
  startAngleDeg: number;
  targetAngleDeg: number;
  rawProgress: number;
}): WheelSpinKinematics {
  const { startAngleDeg, targetAngleDeg, rawProgress } = params;
  const t = Math.max(0, Math.min(1, rawProgress));

  // Smooth quintic-blended deceleration curve: fast initial spin, long silky settle
  const inv = 1 - t;
  const easedProgress = 1 - (0.35 * Math.pow(inv, 3.4) + 0.65 * Math.pow(inv, 4.6));
  const currentAngleDeg =
    startAngleDeg + (targetAngleDeg - startAngleDeg) * easedProgress;

  // Normalized instantaneous angular velocity (1 at launch -> 0 at rest)
  const velocityFactor = Math.max(0, Math.min(1, Math.pow(inv, 2.6)));

  // Subtle pointer bounce as slice dividers (every 45 deg) pass under the top pointer (-90 deg)
  const sweep = 360 / WHEEL_SLICES.length;
  const normalizedAngle = ((currentAngleDeg % sweep) + sweep) % sweep;
  const distFromDivider = Math.min(normalizedAngle, sweep - normalizedAngle);
  const dividerProximity = Math.max(0, 1 - distFromDivider / 9);
  const pointerDeflectionDeg =
    t >= 1 ? 0 : -dividerProximity * (4 + velocityFactor * 14);

  // Landing neon glow ramps up smoothly during the final 16% of deceleration
  const settledGlow =
    t >= 0.84 ? Math.min(1, (t - 0.84) / 0.16) : 0;

  const activeSliceIndex = pickWheelLandingSliceIndex(currentAngleDeg);

  return {
    easedProgress,
    currentAngleDeg,
    velocityFactor,
    pointerDeflectionDeg,
    settledGlow,
    activeSliceIndex,
  };
}

export interface UsageComparisonResult {
  labelA: string;
  labelB: string;
  bytesA: number;
  bytesB: number;
  bytesDelta: number;
  bytesDeltaPercent: number;
  secondsA: number;
  secondsB: number;
  secondsDelta: number;
  secondsDeltaPercent: number;
  daysCountA: number;
  daysCountB: number;
  ratioBarA: number;
  ratioBarB: number;
  timeRatioBarA: number;
  timeRatioBarB: number;
  isSavingBytes: boolean;
  isSavingTime: boolean;
  summaryTextAr: string;
}

/**
 * Pure comparison calculator comparing data (balance/bytes) and time (seconds)
 * between either two specific dates (day-vs-day) or two date intervals (range-vs-range).
 */
export function compareUsageSnapshots(params: {
  records: DailyUsagePoint[];
  mode: 'day-vs-day' | 'range-vs-range';
  dayA?: string;
  dayB?: string;
  rangeA?: { start: string; end: string; label?: string };
  rangeB?: { start: string; end: string; label?: string };
}): UsageComparisonResult {
  const { records, mode } = params;
  const sorted = [...records].sort((a, b) => b.date.localeCompare(a.date));

  let groupA: DailyUsagePoint[] = [];
  let groupB: DailyUsagePoint[] = [];
  let labelA = '';
  let labelB = '';

  if (mode === 'day-vs-day') {
    const targetDayA = params.dayA || sorted[0]?.date || formatDateYmd();
    const targetDayB = params.dayB || sorted[1]?.date || sorted[0]?.date || formatDateYmd();
    groupA = records.filter((r) => r.date === targetDayA);
    groupB = records.filter((r) => r.date === targetDayB);
    labelA = targetDayA;
    labelB = targetDayB;
  } else {
    const startA = params.rangeA?.start || sorted[Math.min(2, sorted.length - 1)]?.date || '';
    const endA = params.rangeA?.end || sorted[0]?.date || '';
    const startB = params.rangeB?.start || sorted[Math.min(5, sorted.length - 1)]?.date || '';
    const endB = params.rangeB?.end || sorted[Math.min(3, sorted.length - 1)]?.date || '';

    const minA = startA <= endA ? startA : endA;
    const maxA = startA <= endA ? endA : startA;
    const minB = startB <= endB ? startB : endB;
    const maxB = startB <= endB ? endB : startB;

    groupA = records.filter((r) => r.date >= minA && r.date <= maxA);
    groupB = records.filter((r) => r.date >= minB && r.date <= maxB);
    labelA = params.rangeA?.label || `${minA} → ${maxA}`;
    labelB = params.rangeB?.label || `${minB} → ${maxB}`;
  }

  const bytesA = groupA.reduce((acc, r) => acc + r.bytesUsed, 0);
  const bytesB = groupB.reduce((acc, r) => acc + r.bytesUsed, 0);
  const secondsA = groupA.reduce((acc, r) => acc + r.secondsUsed, 0);
  const secondsB = groupB.reduce((acc, r) => acc + r.secondsUsed, 0);

  const bytesDelta = bytesA - bytesB;
  const bytesDeltaPercent =
    bytesB > 0
      ? Math.round(((bytesA - bytesB) / bytesB) * 100)
      : bytesA > 0
      ? 100
      : 0;

  const secondsDelta = secondsA - secondsB;
  const secondsDeltaPercent =
    secondsB > 0
      ? Math.round(((secondsA - secondsB) / secondsB) * 100)
      : secondsA > 0
      ? 100
      : 0;

  const maxBytes = Math.max(1, bytesA, bytesB);
  const maxSeconds = Math.max(1, secondsA, secondsB);

  const ratioBarA = Math.max(6, Math.round((bytesA / maxBytes) * 100));
  const ratioBarB = Math.max(6, Math.round((bytesB / maxBytes) * 100));
  const timeRatioBarA = Math.max(6, Math.round((secondsA / maxSeconds) * 100));
  const timeRatioBarB = Math.max(6, Math.round((secondsB / maxSeconds) * 100));

  const isSavingBytes = bytesDelta <= 0;
  const isSavingTime = secondsDelta <= 0;

  const summaryTextAr =
    bytesDelta === 0
      ? 'استهلاك متطابق في الرصيد بين الفترتين'
      : bytesDelta < 0
      ? `انخفاض وتوفير في استهلاك الرصيد بنسبة ${Math.abs(bytesDeltaPercent)}% مقارنة بالفترة الثانية`
      : `ارتفاع في استهلاك الرصيد بنسبة +${bytesDeltaPercent}% مقارنة بالفترة الثانية`;

  return {
    labelA,
    labelB,
    bytesA,
    bytesB,
    bytesDelta,
    bytesDeltaPercent,
    secondsA,
    secondsB,
    secondsDelta,
    secondsDeltaPercent,
    daysCountA: groupA.length,
    daysCountB: groupB.length,
    ratioBarA,
    ratioBarB,
    timeRatioBarA,
    timeRatioBarB,
    isSavingBytes,
    isSavingTime,
    summaryTextAr,
  };
}

export function computeBlockedAppsSummary(
  items: ReadonlyArray<{ id: string; totalBytes: number }>,
  blockedAppIds: ReadonlyArray<string>
): {
  blockedCount: number;
  activeCount: number;
  blockedBytesTotal: number;
} {
  const blockedSet = new Set(blockedAppIds);
  let blockedCount = 0;
  let blockedBytesTotal = 0;

  for (const item of items) {
    if (blockedSet.has(item.id)) {
      blockedCount += 1;
      blockedBytesTotal += item.totalBytes;
    }
  }

  return {
    blockedCount,
    activeCount: Math.max(0, items.length - blockedCount),
    blockedBytesTotal,
  };
}

export function sanitizeOAuthToken(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  if (lower === 'null' || lower === 'undefined') return null;
  return trimmed;
}

export function mapFirebaseAuthErrorToArabic(
  err: unknown,
  fallbackMessage = 'تعذر إتمام المصادقة، يرجى المحاولة لاحقاً'
): string {
  const rawCode =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code ?? '').trim()
      : '';
  const code = rawCode.toLowerCase();

  if (code === 'auth/argument-error') {
    return 'تعذر إتمام المصادقة بسبب نقص أو عدم صلاحية بيانات الدخول، يرجى المحاولة مرة أخرى';
  }
  if (code === 'auth/user-not-found') {
    return 'هذا البريد الإلكتروني غير مسجل لدينا';
  }
  if (code === 'auth/invalid-email' || code === 'auth/missing-email') {
    return 'صيغة البريد الإلكتروني غير صحيحة';
  }
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password') {
    return 'بيانات الدخول غير صحيحة.';
  }
  if (code === 'auth/email-already-in-use') {
    return 'البريد الإلكتروني مستخدم مسبقاً.';
  }
  if (code === 'auth/weak-password') {
    return 'كلمة المرور يجب أن لا تقل عن 6 أحرف أو أرقام';
  }
  if (code === 'auth/too-many-requests') {
    return 'تم إرسال محاولات كثيرة، يرجى الانتظار قليلاً';
  }
  if (code === 'auth/network-request-failed') {
    return 'تعذر الاتصال بالإنترنت، تحقق من الشبكة وحاول مجدداً';
  }
  if (
    code === 'auth/popup-closed-by-user' ||
    code === 'auth/cancelled-popup-request'
  ) {
    return 'تم إلغاء تسجيل الدخول بحساب Google';
  }
  if (code === 'auth/popup-blocked') {
    return 'قام المتصفح بحظر نافذة تسجيل الدخول. يرجى السماح بالنوافذ المنبثقة والمحاولة مجدداً';
  }
  if (code === 'auth/unauthorized-domain') {
    return 'النطاق الحالي غير مضاف في Authorized Domains ضمن إعدادات Firebase Auth';
  }
  if (code === 'auth/user-disabled') {
    return 'تم تعطيل هذا الحساب، يرجى التواصل مع الدعم الفني';
  }
  if (code === 'auth/operation-not-allowed') {
    return 'طريقة المصادقة هذه غير مفعّلة في إعدادات Firebase';
  }
  if (code === 'auth/account-exists-with-different-credential') {
    return 'هذا البريد الإلكتروني مسجل مسبقاً بطريقة دخول أخرى';
  }
  if (code === 'auth/requires-recent-login') {
    return 'انتهت صلاحية الجلسة، أعد تسجيل الدخول ثم حاول مجدداً';
  }
  if (code === 'permission-denied' || code === 'firestore/permission-denied') {
    return 'تعذر إتمام العملية بسبب تعارض في الصلاحيات أو أن البيانات مستخدمة مسبقاً على هذا الجهاز أو لحساب آخر.';
  }
  if (
    code === 'unavailable' ||
    code === 'firestore/unavailable' ||
    code === 'deadline-exceeded' ||
    code === 'firestore/deadline-exceeded'
  ) {
    return 'تعذر الاتصال بالخادم حالياً، تحقق من اتصال الإنترنت وحاول مجدداً.';
  }
  if (code === 'aborted' || code === 'firestore/aborted') {
    return 'حدث تعارض مؤقت أثناء حفظ البيانات، يرجى المحاولة مرة أخرى.';
  }
  if (code === 'failed-precondition' || code === 'firestore/failed-precondition') {
    return 'تعذر إتمام العملية حالياً، يرجى إعادة المحاولة بعد لحظات.';
  }
  if (code === 'resource-exhausted' || code === 'firestore/resource-exhausted') {
    return 'الخادم مشغول حالياً بسبب كثرة الطلبات، يرجى الانتظار قليلاً ثم المحاولة.';
  }
  if (code === 'unauthenticated' || code === 'firestore/unauthenticated') {
    return 'انتهت جلسة الدخول، يرجى إعادة تسجيل الدخول والمحاولة مجدداً.';
  }
  if (code === 'not-found' || code === 'firestore/not-found') {
    return 'لم يتم العثور على بيانات الحساب المطلوبة، يرجى تحديث الصفحة والمحاولة مجدداً.';
  }
  const msg = err instanceof Error ? err.message.trim() : '';
  const msgLower = msg.toLowerCase();
  if (
    msgLower.includes('client is offline') ||
    msgLower.includes('failed to get document because the client is offline') ||
    msgLower.includes('network error') ||
    msgLower.includes('failed to fetch')
  ) {
    return 'تعذر الاتصال بالإنترنت، تحقق من الشبكة وحاول مجدداً.';
  }
  if (msgLower.includes('missing or insufficient permissions')) {
    return 'تعذر إتمام العملية بسبب تعارض في الصلاحيات أو أن البيانات مستخدمة مسبقاً.';
  }
  if (msg.includes('auth/argument-error')) {
    return 'تعذر إتمام المصادقة بسبب نقص أو عدم صلاحية بيانات الدخول، يرجى المحاولة مرة أخرى';
  }
  if (rawCode) {
    return `${fallbackMessage} (${rawCode})`;
  }
  if (msg && !/^[a-z0-9\s.,:;()/_-]+$/i.test(msg)) {
    return msg;
  }
  return fallbackMessage;
}

export function mapPasswordResetFirebaseErrorToArabic(err: unknown): string {
  const rawCode =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code ?? '').trim()
      : '';
  const code = rawCode.toLowerCase();

  if (code === 'auth/network-request-failed') {
    return 'تعذر الاتصال بالإنترنت لإرسال الرابط';
  }
  if (code === 'auth/operation-not-allowed') {
    return 'خدمة استعادة كلمة المرور عبر البريد غير مفعّلة في إعدادات Firebase';
  }
  if (
    code === 'auth/unauthorized-continue-uri' ||
    code === 'auth/invalid-continue-uri'
  ) {
    return 'رابط إعادة التوجيه غير مصرح به في إعدادات Firebase';
  }
  return mapFirebaseAuthErrorToArabic(
    err,
    'تعذر إرسال رابط إعادة تعيين كلمة المرور، يرجى المحاولة لاحقاً'
  );
}

export function buildPasswordResetSuccessMessage(email: string): string {
  const cleanEmail = email.trim();
  return `تم إرسال رابط إعادة تعيين كلمة المرور إلى (${cleanEmail}). إذا لم تجد الرسالة في صندوق الوارد خلال دقيقة، يرجى فحص مجلد الرسائل غير المرغوب فيها (Spam / Junk).`;
}
