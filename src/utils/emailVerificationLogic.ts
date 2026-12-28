/**
 * Pure email verification logic:
 * - ActionCodeSettings builder with permanent public continue URL
 * - Per-user resend cooldown math (prevents Firebase auth/too-many-requests lockouts)
 * - Arabic error mapping & clear Spam/Junk delivery messaging
 */

import {
  buildPasswordResetActionCodeSettings,
  type PasswordResetActionCodeSettings,
} from './passwordResetLogic';
import { mapFirebaseAuthErrorToArabic } from './nitroFeaturesLogic';

export const EMAIL_VERIFICATION_RESEND_COOLDOWN_MS = 60_000;
const RESEND_COOLDOWN_STORAGE_PREFIX = 'nitro_email_verify_sent_at_v1:';

export type EmailVerificationActionCodeSettings = PasswordResetActionCodeSettings;

/**
 * Builds ActionCodeSettings for Firebase `sendEmailVerification` so clicking
 * "Continue" after verifying redirects back to the permanent public app URL
 * with `?emailVerified=1` (never a temporary preview or Android asset origin).
 */
export function buildEmailVerificationActionCodeSettings(
  publicAppUrl?: string
): EmailVerificationActionCodeSettings {
  const base = buildPasswordResetActionCodeSettings(publicAppUrl);
  const separator = base.url.includes('?') ? '&' : '?';
  return {
    url: `${base.url}${separator}emailVerified=1`,
    handleCodeInApp: false,
  };
}

/**
 * Computes remaining resend cooldown in whole seconds (0 when ready to resend).
 */
export function computeResendCooldownRemainingSeconds(
  lastSentAtMillis: number | null | undefined,
  nowMillis: number = Date.now(),
  cooldownMs: number = EMAIL_VERIFICATION_RESEND_COOLDOWN_MS
): number {
  if (
    typeof lastSentAtMillis !== 'number' ||
    !Number.isFinite(lastSentAtMillis) ||
    lastSentAtMillis <= 0
  ) {
    return 0;
  }
  const elapsed = nowMillis - lastSentAtMillis;
  if (elapsed < 0) return 0;
  const remainingMs = cooldownMs - elapsed;
  if (remainingMs <= 0) return 0;
  return Math.ceil(remainingMs / 1000);
}

export function readEmailVerificationLastSentAt(uid: string): number {
  const cleanUid = uid.trim();
  if (!cleanUid || typeof window === 'undefined') return 0;
  try {
    const raw = window.localStorage.getItem(
      `${RESEND_COOLDOWN_STORAGE_PREFIX}${cleanUid}`
    );
    const parsed = Number(raw || '0');
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

export function markEmailVerificationSentNow(
  uid: string,
  nowMillis: number = Date.now()
): void {
  const cleanUid = uid.trim();
  if (!cleanUid || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      `${RESEND_COOLDOWN_STORAGE_PREFIX}${cleanUid}`,
      String(nowMillis)
    );
  } catch {
    // Ignore private-mode / quota errors
  }
}

export function buildEmailVerificationSentMessage(
  email?: string,
  options?: { isResend?: boolean; welcomeGiftDelivered?: boolean }
): string {
  const cleanEmail = (email ?? '').trim();
  const target = cleanEmail ? ` إلى (${cleanEmail})` : ' إلى بريدك الإلكتروني';
  const spamHint =
    'إذا لم تجد الرسالة في صندوق الوارد خلال دقيقة، تحقق من مجلد الرسائل غير المرغوب فيها (Spam / Junk).';

  if (options?.isResend) {
    return `تم إعادة إرسال رابط التفعيل${target}. ${spamHint}`;
  }
  if (options?.welcomeGiftDelivered) {
    return `تم إنشاء الحساب وإرسال رابط التفعيل${target}، كما تم إرسال كود هديتك الترحيبية تلقائياً إلى رسائل الدعم. ${spamHint}`;
  }
  return `تم إنشاء الحساب وإرسال رابط التفعيل${target}. ${spamHint}`;
}

export function mapEmailVerificationErrorToArabic(err: unknown): string {
  const rawCode =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code ?? '').trim()
      : '';
  const code = rawCode.toLowerCase();

  if (code === 'auth/too-many-requests') {
    return 'تم إرسال عدة طلبات تفعيل متتالية. انتظر دقيقة أو دقيقتين ثم حاول مجدداً، وتأكد من فحص مجلد الرسائل غير المرغوب فيها (Spam / Junk) فقد يكون الرابط وصلك بالفعل.';
  }
  if (code === 'auth/network-request-failed') {
    return 'تعذر الاتصال بالإنترنت لإرسال رابط التفعيل. تحقق من اتصالك وحاول مجدداً.';
  }
  if (
    code === 'auth/unauthorized-continue-uri' ||
    code === 'auth/invalid-continue-uri' ||
    code === 'auth/missing-continue-uri'
  ) {
    return 'رابط العودة بعد التفعيل غير مصرح به في إعدادات Firebase.';
  }
  if (code === 'auth/expired-action-code') {
    return 'انتهت صلاحية رابط تفعيل البريد الإلكتروني. يرجى طلب رابط تفعيل جديد من صفحة الحساب.';
  }
  if (code === 'auth/invalid-action-code') {
    return 'رابط التفعيل غير صالح أو تم استخدامه مسبقاً. إذا كنت قد فعّلت بريدك بالفعل، عد للتطبيق واضغط «تحقق من التفعيل».';
  }
  if (code === 'auth/user-token-expired') {
    return 'انتهت صلاحية الجلسة الحالية، يرجى تسجيل الخروج وإعادة تسجيل الدخول.';
  }
  if (code === 'auth/operation-not-allowed') {
    return 'خدمة تفعيل البريد الإلكتروني غير مفعّلة في إعدادات Firebase.';
  }
  return mapFirebaseAuthErrorToArabic(
    err,
    'تعذر إرسال رابط التفعيل حالياً، يرجى المحاولة لاحقاً'
  );
}

export function hasEmailVerifiedReturnParam(search: string): boolean {
  try {
    const params = new URLSearchParams(search || '');
    return params.get('emailVerified') === '1';
  } catch {
    return false;
  }
}
