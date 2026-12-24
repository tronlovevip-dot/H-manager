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

const SHA256_HEX_REGEX = /^[0-9a-f]{64}$/;

/**
 * Validates that a `game_prize_pool` candidate document satisfies every constraint
 * enforced by `isValidGamePrizePoolDoc` in `firestore.rules` before attempting a claim.
 */
export function isValidGamePrizePoolCandidateData(
  docId: string,
  raw: Record<string, unknown> | null | undefined
): boolean {
  if (!raw || !isNitroSafeDocId(docId)) return false;
  if (raw.id !== docId) return false;
  if (raw.status !== 'AVAILABLE') return false;

  const code = typeof raw.code === 'string' ? raw.code : '';
  if (code.length < 4 || code.length > 64 || code.trim().length < 4) return false;

  const maskedCode = typeof raw.masked_code === 'string' ? raw.masked_code : '';
  if (maskedCode.length < 2 || maskedCode.length > 64) return false;

  const codeHash = typeof raw.code_hash === 'string' ? raw.code_hash : '';
  if (!SHA256_HEX_REGEX.test(codeHash)) return false;

  const prizeProfile =
    typeof raw.prize_profile === 'string' ? raw.prize_profile : '';
  if (prizeProfile.length < 1 || prizeProfile.length > 120) return false;

  if (typeof raw.assigned_to_uid !== 'string' || raw.assigned_to_uid.length > 128) {
    return false;
  }
  if (typeof raw.assigned_to_name !== 'string' || raw.assigned_to_name.length > 120) {
    return false;
  }
  if (typeof raw.created_by_uid !== 'string' || !isNitroSafeDocId(raw.created_by_uid)) {
    return false;
  }
  if (
    typeof raw.created_at_millis !== 'number' ||
    !Number.isInteger(raw.created_at_millis) ||
    raw.created_at_millis <= 0
  ) {
    return false;
  }
  if (
    typeof raw.delivered_at_millis !== 'number' ||
    !Number.isInteger(raw.delivered_at_millis) ||
    raw.delivered_at_millis < 0
  ) {
    return false;
  }

  return true;
}

export function mapNitroDirectFirestoreErrorAr(params: {
  err: unknown;
  fallbackAr: string;
  hasCurrentUser: boolean;
  emailVerified: boolean;
}): string {
  const { err, fallbackAr, hasCurrentUser, emailVerified } = params;
  const code = extractFirestoreErrorCode(err);
  const rawMsg = err instanceof Error ? err.message.toLowerCase() : '';

  if (
    code === 'permission-denied' ||
    rawMsg.includes('missing or insufficient permissions') ||
    rawMsg.includes('permission_denied')
  ) {
    if (hasCurrentUser && !emailVerified) {
      return 'يجب تأكيد البريد الإلكتروني لحسابك أولاً للمشاركة في بطائق نيترو.';
    }
    return 'تعذر إتمام العملية بسبب صلاحيات الحساب في قاعدة البيانات. أعد تسجيل الدخول وحاول مجدداً.';
  }
  if (code === 'unauthenticated' || rawMsg.includes('unauthenticated')) {
    return 'انتهت صلاحية جلسة الدخول. يرجى إعادة تسجيل الدخول والمحاولة مجدداً.';
  }
  if (code === 'aborted' || code === 'failed-precondition') {
    return 'تزامن طلب آخر على حسابك. يرجى إعادة المحاولة.';
  }
  if (code === 'resource-exhausted') {
    return 'تم بلوغ الحد اليومي المؤقت للخادم. يرجى المحاولة لاحقاً.';
  }
  if (code === 'invalid-argument') {
    return 'تعذر قبول بيانات البطاقة من الخادم. يرجى إعادة تحميل بطائق نيترو والمحاولة مجدداً.';
  }
  if (code === 'not-found') {
    return 'لم يتم العثور على بيانات الجولة الحالية في الخادم. يرجى تحديث البطاقات.';
  }
  if (code === 'already-exists') {
    return 'تم تسجيل نتيجة هذه البطاقة مسبقاً. يرجى تحديث بطائق نيترو.';
  }
  if (code === 'cancelled') {
    return 'تم إلغاء الطلب قبل اكتماله. يرجى إعادة المحاولة.';
  }
  if (code === 'internal' || code === 'data-loss' || code === 'unknown') {
    return 'حدث خطأ مؤقت في خادم قاعدة البيانات. يرجى إعادة المحاولة بعد لحظات.';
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
