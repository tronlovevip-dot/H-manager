/**
 * Pure, testable helpers for Direct Firestore Nitro Cards operations:
 * - Safe document/request ID sanitization matching firestore.rules `isValidId`
 * - Firestore error classification (connectivity, transient contention, permission, quota)
 * - Clear Arabic customer-facing error messages
 * - Strict minimal `users/{uid}` attempt-deduction payload builder
 */

export const NITRO_SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{4,120}$/;

export function isNitroSafeDocId(id: string): boolean {
  return NITRO_SAFE_ID_REGEX.test(id);
}

/**
 * Normalizes a reveal request ID so it is guaranteed to pass both `isValidId` in firestore.rules
 * (`^[a-zA-Z0-9_-]{4,120}$`) and idempotent replay matching.
 */
export function sanitizeNitroRevealRequestId(rawRequestId: string, cardId: string): string {
  const cleanedRaw = (rawRequestId || '').trim().replace(/[^a-zA-Z0-9_-]/g, '_');
  if (cleanedRaw.length >= 4 && cleanedRaw.length <= 120) {
    return cleanedRaw;
  }
  if (cleanedRaw.length > 120) {
    return cleanedRaw.slice(0, 120);
  }
  const fallback = `rev_${(cardId || '').trim().replace(/[^a-zA-Z0-9_-]/g, '_')}`;
  if (fallback.length >= 4 && fallback.length <= 120) {
    return fallback;
  }
  return fallback.slice(0, 120).padEnd(4, '0');
}

export function extractFirestoreErrorCode(err: unknown): string {
  if (err && typeof err === 'object' && 'code' in err) {
    const raw = String((err as { code?: unknown }).code || '').trim().toLowerCase();
    return raw.startsWith('firestore/') ? raw.slice('firestore/'.length) : raw;
  }
  return '';
}

export function isNitroFirestoreConnectivityError(err: unknown): boolean {
  const code = extractFirestoreErrorCode(err);
  if (
    code === 'unavailable' ||
    code === 'deadline-exceeded' ||
    code === 'network-request-failed'
  ) {
    return true;
  }
  const msg = err instanceof Error ? err.message.toLowerCase() : '';
  return (
    msg.includes('client is offline') ||
    msg.includes('failed to fetch') ||
    msg.includes('network') ||
    msg.includes('unavailable')
  );
}

export function isNitroFirestoreContentionError(err: unknown): boolean {
  const code = extractFirestoreErrorCode(err);
  return code === 'aborted' || code === 'failed-precondition';
}

export function mapNitroDirectFirestoreErrorAr(params: {
  err: unknown;
  fallbackAr: string;
  hasCurrentUser: boolean;
  emailVerified: boolean;
}): string {
  const { err, fallbackAr, hasCurrentUser, emailVerified } = params;
  const code = extractFirestoreErrorCode(err);
  if (code === 'permission-denied') {
    if (hasCurrentUser && !emailVerified) {
      return 'يجب تأكيد البريد الإلكتروني لحسابك أولاً للمشاركة في بطائق نيترو.';
    }
    return 'تعذر إتمام العملية بسبب صلاحيات الحساب في قاعدة البيانات. أعد تسجيل الدخول وحاول مجدداً.';
  }
  if (code === 'aborted' || code === 'failed-precondition') {
    return 'تزامن طلب آخر على حسابك. يرجى إعادة المحاولة.';
  }
  if (code === 'resource-exhausted') {
    return 'تم بلوغ الحد اليومي المؤقت للخادم. يرجى المحاولة لاحقاً.';
  }
  if (isNitroFirestoreConnectivityError(err)) {
    return fallbackAr;
  }
  if (err instanceof Error && /[\u0600-\u06FF]/.test(err.message)) {
    return err.message;
  }
  return fallbackAr;
}

/**
 * Builds the exact minimal fields allowed by the proven `users/{uid}` attempt-deduction rule branch
 * (`affectedKeys().hasOnly(['remaining_game_attempts', 'updated_at'])`) — matching `server/nitroCardsHandler.ts`.
 */
export function buildNitroUserAttemptDecrementPatch<TTimestamp>(
  nextRemainingAttempts: number,
  updatedAt: TTimestamp
): {
  remaining_game_attempts: number;
  updated_at: TTimestamp;
} {
  const safeNext = Number.isFinite(nextRemainingAttempts)
    ? Math.max(0, Math.min(1_000_000, Math.floor(nextRemainingAttempts)))
    : 0;
  return {
    remaining_game_attempts: safeNext,
    updated_at: updatedAt,
  };
}
