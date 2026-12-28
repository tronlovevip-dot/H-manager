/**
 * Pure Firebase Password Reset Action URL & ActionCodeSettings helpers.
 */

export type FirebaseEmailActionMode =
  | 'resetPassword'
  | 'verifyEmail'
  | 'recoverEmail'
  | null;

export interface ParsedFirebaseActionUrl {
  mode: FirebaseEmailActionMode;
  oobCode: string;
  continueUrl: string;
  isPasswordResetAction: boolean;
  isEmailVerificationAction: boolean;
}

export interface PasswordResetActionCodeSettings {
  url: string;
  handleCodeInApp: boolean;
}

export const DEFAULT_PASSWORD_RESET_CONTINUE_URL =
  'https://nitronet.tronlovevip.workers.dev';

function isValidContinueOrigin(rawUrl: string): boolean {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  if (!/^https:\/\//i.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    if (
      !host ||
      host === 'appassets.androidplatform.net' ||
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host.endsWith('.run.app')
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function buildPasswordResetActionCodeSettings(
  publicAppUrl?: string
): PasswordResetActionCodeSettings {
  const candidate = (publicAppUrl ?? '').trim().replace(/\/+$/, '');
  const url =
    candidate && isValidContinueOrigin(candidate)
      ? candidate
      : DEFAULT_PASSWORD_RESET_CONTINUE_URL;
  return {
    url,
    handleCodeInApp: false,
  };
}

export function parseFirebaseActionUrl(search: string): ParsedFirebaseActionUrl {
  const params = new URLSearchParams(search || '');
  const rawMode = (params.get('mode') ?? '').trim();
  const oobCode = (params.get('oobCode') ?? '').trim();
  const continueUrl = (params.get('continueUrl') ?? '').trim();

  const mode: FirebaseEmailActionMode =
    rawMode === 'resetPassword' ||
    rawMode === 'verifyEmail' ||
    rawMode === 'recoverEmail'
      ? rawMode
      : null;

  return {
    mode,
    oobCode,
    continueUrl,
    isPasswordResetAction: mode === 'resetPassword' && oobCode.length > 0,
    isEmailVerificationAction: mode === 'verifyEmail' && oobCode.length > 0,
  };
}

export function isContinueUriConfigError(err: unknown): boolean {
  const code = String((err as { code?: unknown })?.code ?? '').trim().toLowerCase();
  const msg = String((err as { message?: unknown })?.message ?? '').toLowerCase();
  return (
    code === 'auth/unauthorized-continue-uri' ||
    code === 'auth/invalid-continue-uri' ||
    code === 'auth/missing-continue-uri' ||
    msg.includes('unauthorized-continue-uri') ||
    msg.includes('invalid-continue-uri')
  );
}
